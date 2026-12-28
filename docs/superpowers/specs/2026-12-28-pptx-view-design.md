# View a .pptx inside arcterm

Date: 2026-12-28. Status: design, from the brainstorm `.superpowers/brainstorm/pptx-view/`.

## Intent

Open a `.pptx` in arcterm and see its slides, without starting PowerPoint for a look. Viewing only: comments on slides
and comparing two versions are out of this round.

## What exists

- `classifyFile` (`frontend/app/view/code/codeclassify.ts`) calls a `.pptx` `binary`. The File tab and the file window
  then draw `FileStateMessage` (`frontend/app/view/agents/filestatemessage.tsx`): "Binary file", with Open (the OS's
  app) and Show in Explorer. Code draws a "Binary file" state with only Copy path.
- A PDF is its own file class and is drawn by the shared `PdfFrame` (`frontend/app/view/agents/pdfframe.tsx`) in four
  places: the File tab (`filetab.tsx`), the file window (`filewindow/filewindowapp.tsx`), Code (`code/codeviewer.tsx`)
  and Code's side column (`code/codesidepane.tsx`). The terminal's peek draws none and sends to Code.
- `streamFileUrl` (`pdfframe.tsx`) gives the `/wave/stream-file` URL of a path; `useBlobSrc` (`jarvis/localimage.ts`)
  shows that a `fetch` of it works from the page.
- The File tab, the file window and Code's side column (`useSideFile` in `codesidepane.tsx`) poll a file's size and
  modtime and re-read it in place (`readPanelFile`). Code's main column has no watcher: it reads a file when it is
  opened.
- A poll answers nothing while the size and modtime hold, so a deck that failed to parse is not tried again by itself.
- CSP (`src-tauri/tauri.conf.json`): `script-src 'self' 'wasm-unsafe-eval'`, `img-src 'self' data: blob:`, no
  `font-src` and no `worker-src`, so both fall back to `'self'`.

## Findings the design stands on

- `@aiden0z/pptx-renderer` 1.4.0 (Apache-2.0) renders slides as HTML/SVG. The brainstorm's judge ran it on 4 real decks
  (23 to 56 slides, up to 13 MB): each opened in 0.3–0.45 s under a CSP taken from `tauri.conf.json`, JS heap 21–76 MB
  after opening. Nine slides of one deck compared with a Google-exported PDF matched but for a few line breaks. Run in
  Edge on Windows only; WKWebView on a Mac is untried.
- None of the 22 decks in the person's Downloads folder has a chart, SmartArt or video; one has EMF/WMF pictures. So
  charts and SmartArt are untested with this library here.
- From the package's README: `PptxViewer.open(buffer, container, options)`; options `zipLimits`, `lazySlides`,
  `lazyMedia`, `listOptions.windowed`, `scrollContainer`, `externalMedia`, `signal`; methods `setZoom(10–400)`,
  `goToSlide`, `destroy`; events `slideerror`, `nodeerror`. `slidechange` fires on `goToSlide` and after a render
  cycle, **not when the person scrolls**. `externalMedia` defaults to `'allow'`.
- `RECOMMENDED_ZIP_LIMITS`: 4000 entries, 32 MiB per entry, 256 MiB in all, 192 MiB of media.
- PowerPoint's own PDF export was the alternative: about 9 s for a 44-slide deck, Windows only. Not chosen.

## Design

### How slides are drawn

- The library draws them in the app. It is a dependency pinned to exactly `1.4.0`, loaded with a dynamic import the
  first time a deck opens, so it adds nothing to the app's start.
- `pdfjs` is set to `false`: no PDF.js is shipped. An EMF whose only preview is a PDF shows as the library degrades it.
  (Agent's call.)
- `externalMedia: 'block'`: a deck never fetches a picture or a video from the web. (Agent's call.)

### Where it works

- One shared slide view, used in the four places `PdfFrame` is used today: the File tab, the file window, Code and
  Code's side column. The terminal's peek does not draw slides, as with a PDF.
- `.pptx` and `.ppsx`, through a new file class beside `pdf` and `image` (never read as text, no 2 MB gate). `.ppt`,
  `.key`, `.odp` and the rest stay as they are.
- As with a PDF there is no Wrap button and no Preview / Source / Diff switch. (Agent's call.)

### What it looks like

- Slides stacked in one vertical scroll, fitted to the pane's width by default.
- A thin bar on top: the slide on screen out of the total (`5 / 44`), zoom out, zoom in, and Open, which hands the file
  to the OS's app (`getApi().openPath`).
- Ctrl + wheel zooms too (Cmd on a Mac). Zooming keeps the slide on screen in place. (The second half: agent's call.)
- The number follows scrolling, so the view works it out from the scroll position itself: the slide that covers the
  middle of the pane. (Agent's call.)
- Text in a slide can be selected and copied.
- A web link in a slide opens in the browser through `openExternal` and never navigates the app; a link to another
  slide scrolls to it. (The second half: agent's call.)

### When the deck changes on disk

- In the File tab, the file window and Code's side column, a new modtime redraws the deck and stays on the slide that
  was on screen (the last slide when the new deck is shorter).
- Code's main column shows the new version when the file is opened again, as for any other file there. (Agent's call.)
- When the new file does not parse, the deck on screen stays. The view reads it again itself, once a second for 10
  seconds, since it may still be being written. After that the old deck still stays, and the bar says that the file on
  disk cannot be read and this is the version before it. The next change on disk starts over, and a deck that parses
  clears the note and keeps the slide. (Agent's call, builder question 2.)
- A deck that does not parse when it is first opened shows the file message at once, with nothing older to keep; the
  same retries and the next change on disk can still bring its slides up. (Agent's call, builder question 2.)

### When a deck cannot be drawn

- A password-protected or damaged deck, one over 100 MB, or one past the library's recommended ZIP limits shows
  today's file message with Open and Show in Explorer, plus one line saying why. In Code too, which has only Copy path
  today.
- The size is checked from the file's stat, before anything is fetched. (Agent's call.)
- One slide that fails shows its own error in its place; the others still show.
- A part of a slide that cannot be drawn (a chart, SmartArt, an EMF picture) does not hold the feature back: that slide
  carries one line saying something on it is missing and to press Open for the full slide. (Builder question 1.)
- The line comes from what the library reports (`nodeerror`) and from a chart, SmartArt or EMF node that drew nothing.
  A part that draws but looks off cannot be told apart, so it gets no line. (Agent's call.)

### Memory and speed

- Only slides near the one on screen are drawn: `lazySlides`, `lazyMedia` and a windowed list.
- Closing the file or moving to another one aborts an open in progress and calls `destroy()`.
- Measure the memory of a 44-slide deck once, open and after closing, and log it in `docs/open-issues.md` under
  "RAM watch".

## Out of scope

Comments on slides, comparing two versions, speaker notes, animations and transitions, playing video, editing a deck,
searching inside a deck, slide thumbnails, and rendering through PowerPoint or LibreOffice.

## Checks

- Unit tests for the pure parts: the file class, the 100 MB gate, the slide on screen from a scroll position, the slide
  to stay on after a redraw, the retries and the state after them, and the reason line for each failure.
- A small made-up fixture deck, committed: Vietnamese text, a table, a chart and SmartArt, because no real deck tried
  so far has the last two.
- Drawing the fixture is the plan's first task, before any UI, to learn what a chart and SmartArt look like and which
  signal says a part is missing. A poor result does not stop the work: the gap goes to `docs/deferred.md`. (Builder
  question 1; the order is the agent's call.)
- A CDP scenario step that opens the fixture in the File tab and in Code, and checks that slides are drawn, the number
  follows a scroll, zoom works, a slide with a part it could not draw carries its line, a broken deck shows the
  message with Open, and a deck broken while it is on screen stays with the note on the bar.
- A line in `docs/hand-checks.md` for a Mac (WKWebView), which nothing here can try.
- A line in `CHANGELOG.md`, marked big, with its picture.

## Left to the builder

File and component names, the bar's styling per `DESIGN.md`, the zoom steps, how a hidden slide is marked, and the exact
wording of the failure lines.
