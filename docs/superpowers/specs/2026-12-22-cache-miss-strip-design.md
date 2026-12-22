# A clearer cache-miss strip in Chat: design

Date: 2026-12-22. Brainstorm: `.superpowers/brainstorm/cache-miss-strip/brainstorm.json`.

## Goal

Chat's cache-miss strip should say what the miss cost and what to do next, so nobody has to ask what it means. Today it
reads `Cache miss: 751k re-billed, 111m idle`: no cost, no advice, words like "re-billed", and one line that a narrow
pane cuts short. The person had to ask what it meant.

## What runs today

- `claude/arc-mod/hooks/cache-core.ts` builds one string, `cacheMissNotice(entries)`, from the session transcript. A miss
  counts at 20k tokens or more (`NOTICE_MIN_TOKENS`). The cause is `, model switch`, or `, Nm idle` when the idle time
  passed the cache life (5 min or 1 h, read from `cache_creation.ephemeral_1h/5m_input_tokens`). Several misses in one
  turn become `N cache misses: X re-billed`.
- The same string shows in three places:
  - Chat: `cacheMissFromLines(lines)` in `chatpane.tsx` (around line 1475), drawn by `ChatCacheMissStrip` in
    `frontend/app/view/agents/chatcachemiss.tsx` as one truncated orange line above the message box. It hides while a
    turn works and goes when the next turn starts.
  - The TUI band above the prompt (`cache-band.tsx`), set by `reportCacheMiss` in `claude/arc-mod/hooks/register.ts`.
  - An arcterm notification: `register.ts` runs `wsh notify <notice> --level warn --transient`.
- Prices live only in the frontend: `priceFor(model)` in `frontend/app/view/agents/usagepricing.ts`. The mod runs from
  its own installed copy, so it cannot import that file.
- arcterm already labels estimated dollars "at API prices" (the 7-day spend card, `chatlocalcards.tsx:383`). It has no
  field that says whether an account is a subscription or an API key.
- `docs/agents/usage-reporting.md` "Cache miss notice" documents the notice. The CDP scenario `chat-cache-miss`
  (`scripts/cdp/scenarios-chat-cache-miss.mjs`) checks the strip with the text `Cache miss: 51k re-billed, 133m idle`.

## Decisions

### 1. What Chat's strip says: two lines

The example is the person's real miss: 751k tokens on Opus 5.5, 1-hour cache, 111 minutes idle.

- Line 1: `Cache expired after 1 h 51 min idle. 751k tokens billed again, about $5.86 at API prices.`
- Line 2: `Tip: after a long break, start a new session for new work.`

(The brainstorm wrote the example as "111 min" and "about $5.90"; decision 2's hour format and `formatUsd` give the text
above.)

### 2. Words for every cause

| Cause | Line 1 | Line 2 (tip) |
|---|---|---|
| Idle past the cache life | `Cache expired after <idle> idle. <tokens> tokens billed again, about <$> at API prices.` | `Tip: after a long break, start a new session for new work.` |
| Model switch | `Cache started over after a model switch. <tokens> tokens billed again, about <$> at API prices.` | `Tip: switching models in a session starts the cache over.` |
| No known cause | `Cache missed. <tokens> tokens billed again, about <$> at API prices.` | none |
| Several misses in one turn | `<N> cache misses this turn. <tokens> tokens billed again, about <$> at API prices.` | none |

- `<tokens>` keeps today's `formatTokens` (`751k`, `1.2M`).
- `<idle>` is `N min` under an hour, `H h M min` from an hour (`1 h 51 min`; `2 h` when the minutes are 0).
- A model with no price (`priceFor` returns undefined) drops `, about <$> at API prices`; the sentence ends after
  `billed again.`
- Several misses: the cost is the sum of each miss's cost, each priced by its own model and cache life.
- Several misses where any one has no price: the line shows no cost, as for one unpriced model. A partial sum would look
  like the whole cost. (Agent's call, builder question 2.)

### 3. How the cost is worked out

Extra cost of one miss = missed tokens × (cache write price − cache read price) / 1M, from `priceFor(model)`:
`cacheWrite1h` when the session used the 1-hour cache, else `cacheWrite5m`; minus `cacheRead`. It is the cost over what
a cache hit would have cost. Example: 751k × ($8 − $0.20) / 1M = $5.86. Formatted with `formatUsd` (`chatlocal.ts`).
The model is the model of the request that missed; the cache life is the one `turnMisses` tracks.

### 4. Subscriptions: "at API prices" on the line

The dollar figure always says `at API prices`, the words arcterm already uses. arcterm cannot tell a subscription from
an API key, so there is no plan check. The hover text says what the figure means on a subscription (decision 7).

### 5. Where the new words show

- `cache-core.ts` builds the plain words (line 1 without the cost) for all three places: Chat, the TUI band and the
  notification. One place builds the words, so they never drift apart.
- Only Chat adds the cost (`, about <$> at API prices`) and the tip line, since only the frontend has prices.

### 6. What the TUI band and the notification say

Line 1 without the cost and with no tip, for every cause in decision 2:

- `Cache expired after 1 h 51 min idle. 751k tokens billed again.`
- `Cache started over after a model switch. 212k tokens billed again.`
- `Cache missed. 31k tokens billed again.`
- `2 cache misses this turn. 140k tokens billed again.`

### 7. The hover text

The strip's `title`:

> Claude keeps the conversation in a prompt cache for 1 hour. After that, the next message sends it all again at the
> full write price. At API prices this cost about $5.86. On a subscription it costs no money; it uses part of your
> 5-hour limit.

"1 hour" is "5 minutes" when the session used the 5-minute cache. With no price, the sentence "At API prices this cost
about …" is left out. The first two sentences change with the cause; the last two stay:

| Cause | First sentences of the hover text |
|---|---|
| Idle past the cache life | `Claude keeps the conversation in a prompt cache for 1 hour. After that, the next message sends it all again at the full write price.` |
| Model switch | `Claude keeps the conversation in a prompt cache for each model. A new model starts its own cache, so the next message sends it all again at the full write price.` |
| No known cause | `Claude's prompt cache did not have this part of the conversation, so the next message sent it again at the full write price.` (Agent's call, builder question 1: the idle time was inside the cache life, so the text must not blame expiry.) |
| Several misses | `Claude's prompt cache missed <N> times this turn, so those parts were sent again at the full write price.` (Agent's call, builder question 1: the misses can mix causes and cache lives, so the text names neither.) |

### 8. How the strip looks

- Line 1: today's look, 12 px, `text-warning`.
- Line 2: the same size, `text-secondary`.
- The text wraps instead of being cut (`truncate` goes).
- Box, border, padding, place and timing stay as today: above the message box, under the usage-limit strip, hidden while
  a turn works, gone when the next turn starts.

## Build notes

- `cache-core.ts` returns the miss as data (missed tokens, cause, idle ms, cache life, model, and each miss when there
  are several), and builds the plain line from it. `cacheMissNotice` keeps its name and returns the plain line, so
  `register.ts` needs no change beyond the new words. Chat gets a data form (for example
  `cacheMissFromLines` returning the data, or a sibling function) so it can price each miss.
- A pure frontend file (for example `chatcachemiss.ts`) turns the data into the strip's two lines and the hover text,
  with a `chatcachemiss.test.ts` beside it. `chatcachemiss.tsx` draws them. No jsdom tests.
- `cache-core.test.ts` moves to the new words; add cases for the hour format, the model with no price and several misses
  with mixed models.
- The `chat-cache-miss` CDP scenario checks the new line 1 and line 2 text (its fixture is Opus 5.5 with a 1-hour cache,
  51k tokens, 133 min idle). The strip is now taller, so check its height steps still settle.
- `docs/agents/usage-reporting.md` "Cache miss notice" gets the new words.
- One `CHANGELOG.md` line under Changed, written for the user.
- A `- [ ]` "(arcterm)" line in `docs/hand-checks.md` for the TUI band and the notification, which no scenario sees.

## Out of scope

Two ideas from earlier sessions touch this topic and stay out:

- Warn on the sidebar age column when an idle agent's cache has under 5 minutes left (session "Trạng thái sleep và
  idle", 2026-10-13).
- Find what changes the start of the prompt mid-session and rewrites the cache inside an hour (~13 times a day; session
  "Tiêu thụ quota và token 30 ngày", 2026-11-20).
