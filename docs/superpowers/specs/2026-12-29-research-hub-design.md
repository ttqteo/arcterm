# Research hub: an experiment ledger and a paper check, then PDF quotes and new-paper alerts

Date: 2026-12-29. Status: design, from the brainstorm `.superpowers/brainstorm/research-hub/` (gitignored). Board:
`.superpowers/design/research-hub/project/A-file.dc.html` (gitignored).

**What this run builds: parts 1 and 2** (the ledger, its card on a project's Overview, the paper check). Parts 3 and 4
are designed here so the whole reads as one, and each is built in a run of its own later, in that order.

## Intent

arcterm is strong at writing and at review (Doc review, the Paper review council, slide and document previews) and
knows nothing about experiments, evidence or papers. A person doing research keeps those together by hand, with scripts
and tables of their own. This adds what is missing:

1. **An experiment ledger**: every experiment's conclusion and the limits that go with it, beside the rule fixed before
   the run when there is one.
2. **A paper check**: which sentences of a paper say more than the ledger allows.
3. **Quoting a PDF passage** into Chat with its page number.
4. **New papers that touch the topic**, reported weekly.

Any project works with it once it has a ledger file. An experiment needs no preregistration (decision 3).

## What exists

In a research repo it was designed against:

- The preregistration is one Markdown file of several hundred KB with one numbered `###` section per measurement. A section
  holds the question, the rule, the sentences that may and must not be written, and often the result. The numbers of its
  sub-sections differ from one section to the next. A signed section is never reworded.
- Some conclusions are only in commit messages.
- One paper is HTML of about 10,000 words, another is LaTeX with no preregistration.
- A later result can narrow an earlier claim, and a draft then keeps sentences that say too much.

In arcterm:

- A file is previewed by kind in four places: the File tab (`frontend/app/view/agents/filetab.tsx`), the file window
  (`frontend/app/view/filewindow/filewindowapp.tsx`), Code (`frontend/app/view/code/codeviewer.tsx`) and Code's side
  column (`frontend/app/view/code/codesidepane.tsx`). A Marp deck is recognised from its content in all four
  (`isMarpDoc`, `frontend/app/view/code/marpdeck.ts`).
- The file window must not load the cockpit (`frontend/tauri/filewindowimports.test.ts`). It asks the main window to act
  through an event (`FILE_WINDOW_OPEN_CODE_EVENT`).
- A project opts in to Verify with `.arc/verify.json` at its root (`pkg/verifyruns/glob.go`, `LoadConfig`: a missing
  file is not an error).
- `gitinfo.FileAtRef` reads a file at a commit (`GitFileAtRefCommand` over RPC).
- `pkg/chatjudge` runs a fresh, read-only Claude session and parses JSON from its reply (`RunSonnet`, tools Read, Grep
  and Glob, no session kept).
- `pkg/council/cites.go` checks that a quote is in a file near a line. It folds whitespace only, so a quote from HTML
  needs its tags and entities removed first; the draft has 139 entities such as `&#8239;`.
- `gopkg.in/yaml.v3` (Go) and `yaml` (npm) are already dependencies.

## Decisions

1. **The ledger is one file in the project's repo, `.arc/research.yaml`.** A project with the file has a ledger; one
   without shows nothing. The repo and git stay the source of truth, and arcterm adds no database of research data.
2. **The file points, and what it quotes is checked.** An entry points to where the conclusion, and the rule when there
   is one, are written: a passage of a file, or a commit message. arcterm shows the text found there word for word. A
   short rule or allowed sentence in the file is a quote of that passage, and arcterm looks it up there before showing it
   as the rule. (Agent's call.)
3. **A rule is optional.** An entry must have a question, a conclusion and the limits that go with it. An entry with a
   signed rule also shows the rule and whether it still reads as it did when signed. An entry without one says that its
   limits were written after the result was seen, so the two kinds are never taken for each other.
4. **Opening the file shows the ledger**, in all four places files open, with Source one click away. A project's
   Overview gets a small Research card that leads to it.
5. **The paper check reads the whole paper, when the person presses it.** It never runs by itself, and it is a fresh
   session, not the agent that wrote the sentence.
6. **A result of the check is remembered**, and marked out of date by comparing files, with no model call.
7. **Hand labelling is not built.** The person's own reading page works; the ledger only points to its label file.

## Part 1: the ledger

### The file

Required and optional fields. The exact spelling of a pointer is the builder's; the example shows what one must be able
to say. What it holds is made up.

```yaml
experiments:
  - id: "12.41"
    title: "Đo lại với bộ dữ liệu thứ hai: bộ B, 80 câu để dành"
    questions:
      - ask: "Cách xếp mới so với cách cũ"
        result: not_met            # pending | met | not_met | described
        numbers: "61 và 58 câu, p 0,31 và 0,27"
        # optional, both quoted from the rule's passages
        rule: "Một câu đạt khi p không quá 0,05 ở cả hai cách tính"
        allowed: "với bộ dữ liệu thứ hai, chưa thấy cách xếp mới trả lời đúng nhiều câu hơn cách cũ"
      - ask: "Cách cũ chạy ba lượt"
        result: described
    limits:
      - { text: "Phải ghi rõ là chỉ thấy ở bộ A", applies_to: ["12.40"] }
      - "Mới có hai bộ dữ liệu"         # a plain string is a limit on this entry
    conclusion: { file: results/PREREG.md, section: "12.41", part: "22" }
    # optional from here
    signed: 7be03d1c2              # the commit the rule was signed at
    rule:                          # one passage or several
      - { file: results/PREREG.md, section: "12.41", part: "1" }
      - { file: results/PREREG.md, section: "12.41", part: "6" }
    forbidden: { file: results/PREREG.md, section: "12.41", part: "11" }
    results: results/reserved_b.json
    labels: local/handoff/labels_1241.json
  - id: "12.31"
    title: "Bản đầu của cách xếp"
    questions: [{ ask: "Bản đầu hơn bản gốc", result: not_met }]
    limits: ["Chỉ trên 60 câu phát triển"]
    conclusion: { commit: 4f1c2a9be }
papers:
  - paper/draft.html
  - paper/main.tex
registers:                         # optional: files whose headings should each have an entry
  - file: results/PREREG.md
    heading: '^### (12\.\d+)'
    ignore: ["12.9", "12.10"]
watch:                             # part 4 reads this; part 1 ignores it
  keywords: []
  papers: []
```

- A pointer reaches a passage of a file, in the working tree and at a commit, or a commit's message.
- **Before there is a result** (Agent's call): a question is `pending`. An entry whose questions are all pending needs
  no conclusion and no limits, and is not an error. They become required with the first question that has a result.
- **A quoted rule or allowed sentence** (Agent's call) is looked up in the rule's passages, as signed, with the markup
  taken out. One that is not there is an error on that question, and the whole passage is offered instead.
- **A limit may name the entries it applies to** (Agent's call). It then shows on those entries, saying which entry it
  came from, and on its own entry. `applies_to` naming an unknown entry is an error on the row.
- An unknown field is ignored. A malformed file shows the parse error with its line, and Source still opens.
- One entry with a missing required field or a pointer that finds nothing shows its error on its own row. The other
  entries are shown as usual. Nothing is dropped in silence.

### The view

The board shows it: a list of experiments, and the selected one beside it.

- **List**: id, title, result, the day of its last known step. A pending entry says that it is signed, or a draft, with
  no result yet. An entry in error says so. Below the list, one line for
  each heading of a register that has no entry ("12.39 is in PREREG.md but not in the ledger").
- **Selected experiment**:
  - its title; for a signed one the signing commit and whether the rule is unchanged since; for the others, that the
    limits were written after the result;
  - one row per question: the question, its quoted rule when there is one, the conclusion as pending, met, not met or
    described only, with its numbers. The whole signed passage opens under the rows on demand (Agent's call), since a
    rule can be 800 words with a table;
  - what may be written (the quoted sentence) and what must not be, when the entry has them; its limits always, those
    that other entries put on it included;
  - the conclusion word for word, so the person can hold met or not met against it: an agent wrote that word;
  - the paper's sentences that rest on it (part 2).
- The rule check compares the passage at `signed` with the passage now. Different text says the rule changed since
  signing and offers both. A commit or passage that cannot be found is an error on the entry, never a pass.
- The first version does not show what is waiting, how to rerun an experiment, or which one led to which.

It must read well at the File tab's default width (780 px) and wide. A ledger edited on disk while open is read again.

### The Overview card

A project with a ledger gets a Research card on its Overview (`projectoverview.tsx`): how many experiments, how many
sentences the last check reported, whether that check is out of date, and a button that opens the ledger. A ledger that
does not parse says so on the card. A project without the file has no card.

### Keeping it current

- The agent that signs a rule or writes down a result adds or updates the entry in the same commit. arcterm's skills
  tell it so, for a project that has a ledger.
- A project's first entries are written by an agent in that repo, not in this run.

## Part 2: the paper check

- **Starting**: a button in the ledger, for one paper of `papers`. From a file window it goes through the main window,
  since that window may not load the cockpit. One check per paper at a time.
- **What it reads**: the paper and, for every entry, its conclusion and limits, and its rule, allowed and forbidden
  sentences when it has them. The session can only read files. A pending entry is given too: a sentence that states a
  result for it is reported (Agent's call).
- **What it reports**: the sentences that say more than an entry allows or leave out a limit that must go with them.
  Each has the quote, the entry it rests on, the entry whose rule or limit it breaks, and what is missing (Agent's
  call: two entries, because a sentence on one entry can break a limit that another set). It also gives the sentences
  that rest on each entry and are fine, so the entry can list them. A reported sentence is listed under both entries and
  counted once.
- **Checking the quotes**: arcterm takes the markup out of the paper (HTML tags and entities, LaTeX or Markdown as
  needed) and looks each quote up. A quote that is not in the paper is left out and counted ("1 left out: not found in
  the paper").
- **On a reported sentence**: Open in paper opens the paper at that sentence's line in Source. Ignore hides it, and it is
  not reported again until the sentence, or the rule or limit it was held against, changes. An Ignore belongs to that
  pair, so the same sentence held against another limit is still reported.
- **Out of date**: when the paper, the ledger file or any text it points to differs from what the check read.
- **States**: never checked, checking (with a way to stop it), checked with nothing found, checked with sentences, out
  of date, failed. A failed or stopped check keeps the previous result and says what happened.
- **Where it is kept**: arcterm's own data on this machine, not the repo and not the ledger file, because it changes all
  the time. The person's Ignore choices are kept with it.
- The paper may be `.html`, `.tex` or `.md`, and the check covers the listed file alone. For a `.tex` file the view names
  the files it loads (`\input`, `\include`) that were not checked, beside the result, so an empty result on a file that
  only loads chapters never reads as clean. Such a paper lists its chapters in `papers` one by one. The session may still
  open a loaded file to read what a macro stands for, as an `\input{numbers}` needs. A change in a loaded file does not mark
  the check out of date.

The check can be wrong both ways and nobody has measured how often. The view therefore always shows the quote beside the
rule or limit, and never calls a paper correct: with nothing found it says that no sentence was reported.

## Part 3 (later run): quoting a PDF

- Select a passage in a PDF, press a key, and it goes into the agent's chat box with the file's name and page number, as
  a quote from a text file does today (spec `2026-11-25-file-quote-design.md`).
- This needs a viewer of arcterm's own. Today a PDF is an iframe on WebView2's viewer
  (`frontend/app/view/agents/pdfframe.tsx`), which gives no selection and no page. pdf.js replaces it wherever a PDF
  opens, loaded with the first PDF, and keeps scroll, zoom and find.
- Measure its RAM with a long paper before keeping it, and log it under "RAM watch" in `docs/open-issues.md`.
- Not in it: highlights and notes, opening a PDF at a cited page, remembering the reading place.

## Part 4 (later run): new papers

- `watch` in the ledger file names keywords and the papers to follow. Without it nothing runs.
- Once a week arcterm asks arXiv for new papers by keyword and Semantic Scholar for papers that cite the followed ones.
  A cheap model reads the abstracts and keeps at most five, each with one sentence on what it touches.
- They go to Jarvis's Waiting on you, each with Open, Read later and Not relevant. A dismissed paper is not reported
  again.
- Only keywords and paper ids leave the machine.

## Not doing

- A reference manager like Zotero, notes like Obsidian, or a visual LaTeX editor (`docs/deferred.md`, "Editable LaTeX
  visual mode").
- A database of research data. The files in the repo are the source.
- In the paper check: numbers that differ from a result file, results that changed after a sentence was written, and
  claims with no source. Checking only the changed sentences in Doc review, and marking sentences with an experiment id,
  can be added later on top of this, and so can following the files a LaTeX paper loads.
- A labelling screen, a list of the project's papers, and checking `.bib` in the app: the person's page and the skills
  `arxiv`, `llm-wiki` and `paper` do these.

## How it is tested

- **Pure logic, unit tests**: reading the file (every optional part missing, a pending entry, a malformed file, one bad
  entry among good ones), a quote that is not in its passage, a limit put on another entry, finding a pointer, comparing the rule with its signed version, headings without an entry, taking markup out and
  finding a quote, the files a `.tex` loads, out of date, and what Ignore hides.
- **A scenario on a fixture repo** (`task verify:ui`): the ledger in the File tab with a signed entry, an unsigned one,
  a pending one and one in error; the Overview card; a check with a stubbed session that reports one sentence; Ignore; out of date
  after the paper changes; Source. A second step opens the ledger in Code. The board above is what the first screen
  should look like.
- **By hand, in a real research repo, after its ledger is written** (`docs/hand-checks.md`):
  - Check a draft as it was just before a correction, with the later result in the ledger. It must report the sentence
    whose claim the correction narrowed.
  - Check the draft after that commit. The same sentence must not come back. Count the sentences reported by mistake.
  - Check a paper against entries that have no signed rule. The ledger and the check must work without any
    preregistration.

## Left to the builder

- How a pointer is written in YAML, as long as it reaches a passage of a file at a commit and a commit's message.
- The model and effort of the check, chosen after trying it on the old draft.
- How the view is wired into the four places, and how the file window asks the main window to run a check.
- Keys, motion and wording, following `DESIGN.md`.
- Caching the text at the signing commit, so opening the ledger does not call git each time.

## Builder's decisions (2026-12-30)

Made by the run that builds parts 1 and 2, nobody being there to ask. Where one differs from the text above, it wins.

1. **wavesrv reads the ledger, the views only draw it.** One package, `pkg/research`, parses the file, follows the
   pointers, compares the rule and runs the check; one RPC answers the whole ledger. So the four places and the Overview
   card share one reading, and all the logic is Go with Go tests.
2. **A file window starts a check itself, with no event to the main window.** The text above sends it through the main
   window because a file window may not load the cockpit. The check runs in wavesrv, and a file window already has its own
   RPC client (it reads its file with it), so it calls the same command as the other places and loads nothing.
3. **Pointers.** `{ commit: <hash> }` is a commit's message. `{ file, section, part }` is a passage: `section` is the start
   of a heading ("12.41" is the heading `### 12.41 …`, never `12.4` or `12.410`), `part` the number of a bold numbered
   paragraph (`**22. …`) or of a sub-heading in it. `{ file, quote }` is the paragraph that holds those words, for a file
   without numbered headings (`.tex`, `.html`, a plain note). `{ file }` alone is a whole short file. Every pointer field
   takes one or a list. A pointer that fits two places is an error, not a guess.
4. **A pointer stays inside the project, and a commit is a hex hash.** The file may come from a repo someone else wrote,
   and its text goes to a model: a path that leaves the root (`..`, absolute, through a link) and a commit that is not 7 to
   40 hex digits are refused before a file or git is touched.
5. **`read_on` (optional) is the day the result was read**, such as `2026-12-26` or `2026-12-26 09:33`. The list's day is
   the newest of `read_on`, the conclusion commit's day and the signing commit's day. Measured on a
   large repo: `git blame` of three passages of a long file took 40 s, and walking that file's history had not ended after
   two minutes, so arcterm never derives a passage's day from history.
6. **`results` and `labels` are links.** A path that is not on this machine says so beside it and is not an error of the
   entry: a label file is often ignored by git.
7. **The view asks again every 2 s with the stamp it holds.** The stamp covers size and modtime of the ledger, of every
   file it points to and of the papers, and the check's own state. An unchanged stamp costs a few stat calls. One
   mechanism then covers an edited ledger, an edited paper, a check that moves on and an Ignore pressed in another window.
8. **The text at a commit is kept in memory** by commit and pointer for wavesrv's life: a commit never changes.
9. **The model names a rule or a limit by an id, never in its own words.** The prompt numbers every rule, allowed sentence,
   forbidden passage and limit; the answer names one, and Go puts the text there. The quote is widened to the whole
   sentence it sits in. An Ignore is then tied to two texts that stay the same from one check to the next.
10. **The paper goes into the prompt as the plain text the quotes are looked up in**, and its hash is taken from the same
    read, so what was checked and what is compared later are one text. LaTeX macros keep their names.
11. **An entry in error is left out of a check, and the result names it** ("Not checked against 12.35: it has an error").
12. **The check's stub is a file in a dev app's data folder**, read only there (`wavebase.IsDevApp()`), so a scenario runs
    the whole path (parsing, looking quotes up, keeping, ignoring) without a model.
13. **The switch reads "Ledger" and "Source" in words** for this file, as the board draws it; other files keep icons.
    The file opens on Ledger whatever view another file was left in, and on Source when it is opened at a line.
14. **Interface text is English**, like the rest of arcterm. The Vietnamese on the board that is not from the ledger
    ("Đạt", "Không đạt", "Chỉ mô tả") reads Met, Not met and Described only.
15. **A new skill, `arc:research`,** tells an agent to keep the ledger current. No existing skill fires at the moment a rule
    is signed or a result is read.
16. **A ledger deleted while it is open shows the place's own "file is gone" block** where the place rereads its file (the
    File tab, the file window, Code's side column). Code's main view does not, so there the ledger view says it itself. In
    each, the ledger comes back with the file.
17. **An entry with `signed` is always shown as signed.** When its commit or a passage at it cannot be found, the entry says
    that the signed rule could not be compared, beside its error, and never that its limits were written after the result.
18. **The paper check's lines take at most half of the view** and scroll past that, at every width, so a paper listed
    chapter by chapter never hides the experiments.
19. **Back and Forward in Code return a file that has a Preview in the view it was left in.** Code has one view for every
    file, and opening a ledger sets it, so without this the files around a ledger came back in the wrong one.
20. **The check runs on sonnet at low effort**, chosen on two drafts, one session each (the numbers are beside the constants
    in `pkg/research/check.go`). A limit counts as missing only when its absence changes the claim, or when the ledger says
    to state it beside that result.
