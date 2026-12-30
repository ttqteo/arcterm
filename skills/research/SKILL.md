---
name: research
description: Use in a project that has `.arc/research.yaml`, when you sign or change the rule of an experiment, read or write down a result, or are asked for an experiment ledger in any project — keeps the ledger arcterm shows and checks papers against, with each experiment's conclusion, its limits and the rule fixed before the run.
---

# Keeping the experiment ledger

`.arc/research.yaml` at the project's root is the experiment ledger. arcterm opens it as a ledger (each experiment with
its conclusion, its limits and, when there is one, the rule fixed before the run) and checks the listed papers against
it. The file **points** at what is written elsewhere in the repo and in commit messages; arcterm shows the text it finds
there word for word.

Without the file there is no ledger. Make one **only when the person asks**.

## When to write

- **You signed or changed a rule, or wrote down a result:** add or update the entry in the **same commit**.
- **`signed`** is the hash of the commit the rule was signed at. You know it only after that commit, so write the entry
  with the rule and add `signed` with the **next commit**.
- **A result narrows another entry's claim** ("true only for this model"): put a limit on every entry it touches with
  `applies_to`, not only on your own.

## Honesty rules

- **`rule` and `allowed` under a question are quotes.** Copy them word for word from the entry's `rule` passages.
  arcterm looks them up there and shows an error for one it does not find.
- **Never reword a signed passage** to make the ledger agree with a result. arcterm compares it with its signed version
  and says that the rule changed. A wrong rule stays; say what is wrong in a limit or a later entry.
- `result` is your reading of the conclusion, shown beside it word for word. A rule half met is not `met`.

## The file

```yaml
experiments:
  - id: "12.41"                      # quote it: a plain 12.40 is a number
    title: "The new ranking on a second dataset, 80 held-out queries"
    signed: 7be03d1c2                # the commit the rule was signed at
    rule:
      - { file: results/PREREG.md, section: "12.41", part: "1" }
      - { file: results/PREREG.md, section: "12.41", part: "6" }
    forbidden: { file: results/PREREG.md, section: "12.41", part: "11" }
    questions:
      - ask: "The new ranking against the baseline"
        result: not_met
        numbers: "61 and 58 queries, p 0.31 and 0.27"
        rule: "A question is met when p is at most 0.05 under both tests"
        allowed: "on the second dataset the new ranking was not seen to answer more queries than the baseline"
    limits:
      - "Only two datasets were measured"
      - { text: "Say that it was seen on the first dataset only", applies_to: ["12.40"] }
    conclusion: { file: results/PREREG.md, section: "12.41", part: "22" }
    read_on: "2026-12-26 09:33"
    results: results/reserved_second.json
    labels: local/labels_1241.json

  - id: "12.31"                      # no signed rule: arcterm says the limits came after the result
    title: "First generation of the selector"
    questions:
      - { ask: "It beats the baseline", result: not_met }
    limits: ["On the development queries only"]
    conclusion: { commit: 4f1c2a9be }

  - id: "12.42"                      # pending: needs no conclusion and no limits yet
    title: "The same measurement on a third dataset"
    signed: 4f0b2c19a
    rule: { file: results/PREREG.md, section: "12.42", part: "8" }
    questions:
      - { ask: "The new ranking against the baseline", result: pending }

papers:
  - paper/draft.html
  - paper/main.tex
registers:
  - file: results/PREREG.md
    heading: '^### (12\.\d+)'
    ignore: ["12.9"]
```

### Fields

- **Top level:** `experiments`, `papers`, `registers`, `watch` (ignored for now). Unknown fields are ignored everywhere.
- **Entry:** `id`, `title`, `questions`, `limits`, `conclusion`; optional `signed`, `rule`, `forbidden`, `read_on`,
  `results`, `labels`. `id`, `title` and at least one question are required; `conclusion` and at least one limit are
  required once any question has a result.
- **Question:** `ask`, `result` (`pending | met | not_met | described`), optional `numbers`, `rule`, `allowed`.
- **Limit:** a string, or `{ text, applies_to: [ids] }`.
- **`read_on`:** the day the result was read, `2026-12-26` or `2026-12-26 09:33`.
- **`results`, `labels`:** paths to files; one that is not on this machine is only marked so.
- **Register:** `file`, `heading` (a regular expression whose first group is the id), optional `ignore`. arcterm lists
  each heading that has no entry.
- **`papers`:** `.html`, `.htm`, `.tex` or `.md`. A check covers the listed file alone, so list a LaTeX paper's chapters
  one by one.

### Pointers

`conclusion`, `rule` and `forbidden` take one pointer or a list.

| Pointer | Points at |
|---|---|
| `{ commit: <hash> }` | that commit's message |
| `{ file }` | a whole short file |
| `{ file, section }` | the heading that starts with `section`, down to the next heading of its level or higher |
| `{ file, section, part }` | the bold numbered paragraph (`**22. …`) or sub-heading `part` inside it |
| `{ file, quote }` | the paragraph that holds those words, for `.tex`, `.html` or a plain note |

A pointer stays inside the project, and a commit is 7 to 40 hex digits. One that finds nothing, or two places, is an
error on the entry.

## After writing

Open `.arc/research.yaml` in arcterm, or ask the person to: an entry in error says why on its own row.
