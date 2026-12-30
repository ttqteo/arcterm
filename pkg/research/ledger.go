// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Reading a project's ledger: the file, what its pointers find, the rule against its signed version, and the headings no
// entry covers.
package research

import (
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/wavetermdev/waveterm/pkg/gitinfo"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const ledgerRel = ".arc/research.yaml"

// ledgerFileMax bounds one file read for a pointer or a register.
const ledgerFileMax = 8 << 20

var (
	ledgerHashRe     = regexp.MustCompile(`^[0-9a-fA-F]{7,40}$`)
	ledgerErrOutside = errors.New("the path leaves the project")
)

type ledgerCacheKey struct {
	root, commit string
	pointer      ledgerPointer // zero for the commit itself
}

// Reader reads ledgers. It keeps what it read at a commit, which never changes; a failure is not kept.
type Reader struct {
	commit func(ctx context.Context, cwd, rev string) (*gitinfo.CommitRecord, error)
	fileAt func(ctx context.Context, cwd, ref, path string, maxBytes int64) (*gitinfo.FileContent, error)

	mu      sync.Mutex
	commits map[ledgerCacheKey]*gitinfo.CommitRecord
	signed  map[ledgerCacheKey]string
}

func NewReader() *Reader {
	return &Reader{
		commit:  gitinfo.ReadCommit,
		fileAt:  gitinfo.FileAtRef,
		commits: map[ledgerCacheKey]*gitinfo.CommitRecord{},
		signed:  map[ledgerCacheKey]string{},
	}
}

// ledgerFileRead is a file of the working tree, read once per Read.
type ledgerFileRead struct {
	text string
	err  error
}

// ledgerReading is one Read.
type ledgerReading struct {
	*Reader
	ctx   context.Context
	root  string
	dir   *os.Root // every path of the ledger is opened through it, so none leaves the project
	files []string
	disk  map[string]ledgerFileRead
	blobs map[[2]string]ledgerFileRead // by commit and path
}

// Read answers the ledger of the project at root, resolved, and every file the answer depends on, there or not. An
// error is a read that could not be made at all: what is wrong with the ledger or an entry is in the answer. The papers
// carry no check state.
func (r *Reader) Read(ctx context.Context, root string) (*wshrpc.ResearchLedger, []string, error) {
	file := filepath.Join(root, filepath.FromSlash(ledgerRel))
	ledger := &wshrpc.ResearchLedger{
		Root: root, File: file,
		Experiments: []wshrpc.ResearchExperiment{}, Gaps: []wshrpc.ResearchGap{},
		Problems: []string{}, Papers: []wshrpc.ResearchPaper{},
	}
	rd := &ledgerReading{Reader: r, ctx: ctx, root: root, files: []string{file},
		disk: map[string]ledgerFileRead{}, blobs: map[[2]string]ledgerFileRead{}}
	dir, err := os.OpenRoot(root)
	if errors.Is(err, fs.ErrNotExist) {
		ledger.Missing = true
		return ledger, rd.files, nil
	}
	if err != nil {
		return nil, nil, fmt.Errorf("research: %w", err)
	}
	defer dir.Close()
	rd.dir = dir
	src, err := rd.readFile(ledgerRel)
	if errors.Is(err, fs.ErrNotExist) {
		ledger.Missing = true
		return ledger, rd.files, nil
	}
	if err != nil {
		return nil, nil, fmt.Errorf("research: reading %s: %w", file, err)
	}
	doc, perr := parseLedger([]byte(src))
	if perr != nil {
		ledger.Error, ledger.ErrorLine = perr.msg, perr.line
		return ledger, rd.files, nil
	}

	ledger.Experiments = rd.experiments(doc.entries)
	ledger.Gaps, ledger.Problems = rd.registers(doc)
	for _, p := range doc.papers {
		ledger.Papers = append(ledger.Papers, rd.paper(p))
	}
	// a git call cut by the caller reads as a commit that is not there
	if err := ctx.Err(); err != nil {
		return nil, nil, fmt.Errorf("research: %w", err)
	}
	return ledger, rd.files, nil
}

// local resolves a path the ledger wrote, noting it as a file the answer depends on.
func (rd *ledgerReading) local(rel string) (abs string, err error) {
	if !filepath.IsLocal(filepath.FromSlash(rel)) {
		return "", ledgerErrOutside
	}
	abs = filepath.Join(rd.root, filepath.FromSlash(rel))
	if !slices.Contains(rd.files, abs) {
		rd.files = append(rd.files, abs)
	}
	return abs, nil
}

func (rd *ledgerReading) readFile(rel string) (string, error) {
	if got, ok := rd.disk[rel]; ok {
		return got.text, got.err
	}
	text, err := rd.readFileOnce(rel)
	rd.disk[rel] = ledgerFileRead{text, err}
	return text, err
}

func (rd *ledgerReading) readFileOnce(rel string) (string, error) {
	if _, err := rd.local(rel); err != nil {
		return "", err
	}
	f, err := rd.dir.Open(filepath.FromSlash(rel))
	if err != nil {
		return "", err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, ledgerFileMax+1))
	switch {
	case err != nil:
		return "", err
	case len(data) > ledgerFileMax:
		return "", fmt.Errorf("the file is over %d MB", ledgerFileMax>>20)
	case !utf8.Valid(data):
		return "", errors.New("the file is not UTF-8 text")
	}
	return string(data), nil
}

func (rd *ledgerReading) commitRecord(rev string) (*gitinfo.CommitRecord, error) {
	if !ledgerHashRe.MatchString(rev) {
		return nil, fmt.Errorf("%q is not a commit hash (7 to 40 hex digits)", rev)
	}
	key := ledgerCacheKey{root: rd.root, commit: rev}
	rd.mu.Lock()
	record := rd.commits[key]
	rd.mu.Unlock()
	if record != nil {
		return record, nil
	}
	record, err := rd.commit(rd.ctx, rd.root, rev)
	if errors.Is(err, gitinfo.ErrNoCommit) {
		return nil, fmt.Errorf("there is no commit %s in this repository", rev)
	}
	if err != nil {
		return nil, fmt.Errorf("commit %s cannot be read: %w", rev, err)
	}
	rd.mu.Lock()
	rd.commits[key] = record
	rd.mu.Unlock()
	return record, nil
}

// signedText is what p finds at rev.
func (rd *ledgerReading) signedText(rev string, p ledgerPointer) (string, error) {
	if p.Commit != "" { // a message reads the same at every commit
		record, err := rd.commitRecord(p.Commit)
		if err != nil {
			return "", err
		}
		return record.Message, nil
	}
	key := ledgerCacheKey{root: rd.root, commit: rev, pointer: p}
	rd.mu.Lock()
	text, ok := rd.signed[key]
	rd.mu.Unlock()
	if ok {
		return text, nil
	}
	blob, err := rd.blob(rev, filepath.ToSlash(p.File))
	if err != nil {
		return "", fmt.Errorf("%s: %w", passageWhere(p), err)
	}
	span, err := passageFind(blob, p)
	if err != nil {
		return "", err
	}
	rd.mu.Lock()
	rd.signed[key] = span.text
	rd.mu.Unlock()
	return span.text, nil
}

func (rd *ledgerReading) blob(rev, rel string) (string, error) {
	key := [2]string{rev, rel}
	got, ok := rd.blobs[key]
	if !ok {
		got.text, got.err = rd.blobOnce(rev, rel)
		rd.blobs[key] = got
	}
	return got.text, got.err
}

func (rd *ledgerReading) blobOnce(rev, rel string) (string, error) {
	// git's "./" form reads from root, and "../" would climb out of it
	if !filepath.IsLocal(filepath.FromSlash(rel)) {
		return "", ledgerErrOutside
	}
	content, err := rd.fileAt(rd.ctx, rd.root, rev, rel, ledgerFileMax)
	switch {
	case err != nil:
		return "", err
	case !content.IsRepo:
		return "", errors.New("the project is not a git repository")
	case content.Missing:
		return "", errors.New("the file is not there at that commit")
	case content.TooLarge || content.Binary:
		return "", errors.New("the file at that commit is not text that can be read")
	}
	return content.Content, nil
}

// passage is what p finds now.
func (rd *ledgerReading) passage(p ledgerPointer) wshrpc.ResearchPassage {
	out := wshrpc.ResearchPassage{Where: passageWhere(p)}
	if p.Commit != "" {
		out.Commit = p.Commit
		record, err := rd.commitRecord(p.Commit)
		if err != nil {
			out.Error = fmt.Sprintf("%s: %v", out.Where, err)
			return out
		}
		out.Text = record.Message
		return out
	}
	out.File = filepath.ToSlash(p.File)
	src, err := rd.readFile(out.File)
	if errors.Is(err, fs.ErrNotExist) {
		err = errors.New("the file is missing")
	}
	if err != nil {
		out.Error = fmt.Sprintf("%s: %v", out.Where, err)
		return out
	}
	span, err := passageFind(src, p)
	if err != nil {
		out.Error = err.Error()
		return out
	}
	out.Text, out.Line, out.EndLine = span.text, span.line, span.end
	return out
}

// experiments resolves the entries, then puts the limits that name other entries on them.
func (rd *ledgerReading) experiments(entries []ledgerEntry) []wshrpc.ResearchExperiment {
	out := []wshrpc.ResearchExperiment{}
	byID := map[string]int{} // the first entry of each id
	seen := map[string]int{}
	for i, raw := range entries {
		e := rd.experiment(raw)
		// every entry of the answer has an id of its own, so a view can name its rows
		switch {
		case raw.ID == "":
			e.Id = fmt.Sprintf("#%d", i+1)
			e.Errors = append(e.Errors, "the entry has no id")
		case seen[raw.ID] > 0:
			e.Id = fmt.Sprintf("%s (%d)", raw.ID, seen[raw.ID]+1)
			e.Errors = append(e.Errors, fmt.Sprintf("id %q is already used by an earlier entry", raw.ID))
		default:
			byID[raw.ID] = i
		}
		seen[raw.ID]++
		out = append(out, e)
	}

	// each entry's own limits first, then those others put on it
	type foreign struct {
		to    int
		limit wshrpc.ResearchLimit
	}
	var put []foreign
	for i, raw := range entries {
		for _, l := range raw.Limits {
			limit := wshrpc.ResearchLimit{Text: l.Text, AppliesTo: []string{}}
			var targets []int
			for _, id := range l.AppliesTo {
				j, ok := byID[id]
				switch {
				case !ok:
					out[i].Errors = append(out[i].Errors, fmt.Sprintf("a limit applies to %q, and no entry has that id", id))
				case j != i && !slices.Contains(targets, j):
					targets = append(targets, j)
					limit.AppliesTo = append(limit.AppliesTo, id)
				}
			}
			out[i].Limits = append(out[i].Limits, limit)
			from := limit
			from.From = out[i].Id
			for _, j := range targets {
				put = append(put, foreign{j, from})
			}
		}
	}
	for _, f := range put {
		out[f.to].Limits = append(out[f.to].Limits, f.limit)
	}

	for i, raw := range entries {
		if !slices.ContainsFunc(out[i].Questions, func(q wshrpc.ResearchQuestion) bool { return q.Result != "" && q.Result != "pending" }) {
			continue
		}
		if len(raw.Conclusion) == 0 {
			out[i].Errors = append(out[i].Errors, "a question has a result, so the entry needs a conclusion")
		}
		if len(raw.Limits) == 0 { // one another entry put here is not its own
			out[i].Errors = append(out[i].Errors, "a question has a result, so the entry needs at least one limit of its own")
		}
	}
	return out
}

// experiment resolves one entry, but for its id and limits, which depend on the others.
func (rd *ledgerReading) experiment(raw ledgerEntry) wshrpc.ResearchExperiment {
	e := wshrpc.ResearchExperiment{
		Id: raw.ID, Title: raw.Title,
		Questions: []wshrpc.ResearchQuestion{}, Limits: []wshrpc.ResearchLimit{},
		Conclusion: []wshrpc.ResearchPassage{}, Rule: []wshrpc.ResearchPassage{}, Forbidden: []wshrpc.ResearchPassage{},
		Errors: append([]string{}, raw.Errors...),
	}
	if e.Title == "" {
		e.Errors = append(e.Errors, "the entry has no title")
	}
	if !slices.ContainsFunc(raw.Questions, func(q ledgerQuestion) bool { return q.Ask != "" && q.Result != "" }) {
		e.Errors = append(e.Errors, "the entry has no question with `ask` and a known `result`")
	}
	e.Pending = len(raw.Questions) > 0 && !slices.ContainsFunc(raw.Questions, func(q ledgerQuestion) bool { return q.Result != "pending" })

	var day int64
	resolve := func(pointers []ledgerPointer, into *[]wshrpc.ResearchPassage) {
		for _, p := range pointers {
			passage := rd.passage(p)
			if passage.Error != "" {
				e.Errors = append(e.Errors, passage.Error)
			}
			*into = append(*into, passage)
		}
	}
	resolve(raw.Conclusion, &e.Conclusion)
	resolve(raw.Rule, &e.Rule)
	resolve(raw.Forbidden, &e.Forbidden)
	for _, p := range raw.Conclusion {
		if p.Commit == "" {
			continue
		}
		if record, err := rd.commitRecord(p.Commit); err == nil { // the error is on the passage already
			day = max(day, record.Time.UnixMilli())
		}
	}

	quoted, complete := rd.ruleCheck(raw, &e)
	if e.Signed != nil {
		day = max(day, e.Signed.Ts)
	}
	for _, q := range raw.Questions {
		out := wshrpc.ResearchQuestion{Ask: q.Ask, Result: q.Result, Numbers: q.Numbers, Rule: q.Rule, Allowed: q.Allowed,
			Errors: append([]string{}, q.Errors...)}
		for _, field := range [][2]string{{"rule", q.Rule}, {"allowed", q.Allowed}} {
			name, quote := field[0], field[1]
			holds := func(plain *Plain) bool {
				_, ok := plain.Find(quote)
				return ok
			}
			switch {
			case quote == "" || slices.ContainsFunc(quoted, holds):
			case len(raw.Rule) == 0:
				out.Errors = append(out.Errors, name+": there is no rule passage for this quote to be in")
			case !complete:
				out.Errors = append(out.Errors, name+": the quote cannot be checked, since the rule could not all be read")
			default:
				out.Errors = append(out.Errors, fmt.Sprintf("%s: not in the rule's passages: %q", name, quote))
			}
		}
		e.Questions = append(e.Questions, out)
	}

	if raw.ReadOn != "" {
		at, err := time.ParseInLocation("2006-01-02 15:04", raw.ReadOn, time.Local)
		if err != nil {
			at, err = time.ParseInLocation(time.DateOnly, raw.ReadOn, time.Local)
		}
		if err != nil {
			e.Errors = append(e.Errors, fmt.Sprintf("read_on %q is not a day such as 2026-12-26 or 2026-12-26 09:33", raw.ReadOn))
		} else {
			e.ReadOn = raw.ReadOn
			day = max(day, at.UnixMilli())
		}
	}
	e.DayTs = day
	e.Results = rd.link("results", raw.Results, &e)
	e.Labels = rd.link("labels", raw.Labels, &e)
	return e
}

// ruleCheck compares a signed entry's rule with its signed version, and answers the texts a question may quote: the rule
// as signed, or as it is now when the entry is not signed. complete false: some of the rule could not be read.
func (rd *ledgerReading) ruleCheck(raw ledgerEntry, e *wshrpc.ResearchExperiment) (quoted []*Plain, complete bool) {
	complete = !raw.BadRule
	quote := func(p ledgerPointer, text string) {
		kind, ok := KindOf(p.File)
		switch {
		case !ok: // a commit's message, and a file of no known kind
			kind = KindMarkdown
		case kind == KindHTML && p.Quote != "": // already plain (passageQuoted)
			kind = KindPlain
		}
		quoted = append(quoted, StripMarkup(kind, text))
	}
	if !raw.HasSigned {
		for i, p := range raw.Rule {
			if e.Rule[i].Error != "" {
				complete = false
				continue
			}
			quote(p, e.Rule[i].Text)
		}
		return quoted, complete
	}

	e.Signed = &wshrpc.ResearchCommit{Hash: raw.Signed}
	e.RuleCheck = "unchanged"
	unknown := func(format string, args ...any) {
		e.RuleCheck = "unknown"
		if format != "" {
			e.Errors = append(e.Errors, fmt.Sprintf(format, args...))
		}
	}
	if raw.BadRule {
		unknown("")
	}
	if len(raw.Rule) == 0 {
		unknown("signed, but there is no rule to compare")
	}
	if raw.Signed == "" {
		unknown("signed: write the commit hash itself, as in `signed: 1a2b3c4d`")
		return nil, false
	}
	record, err := rd.commitRecord(raw.Signed)
	if err != nil {
		unknown("signed: %v", err)
		return nil, false
	}
	subject, _, _ := strings.Cut(record.Message, "\n")
	e.Signed = &wshrpc.ResearchCommit{Hash: record.Hash, Subject: strings.TrimSpace(subject), Ts: record.Time.UnixMilli()}
	for i, p := range raw.Rule {
		text, err := rd.signedText(raw.Signed, p)
		if err != nil {
			unknown("as signed at %s, %v", raw.Signed, err)
			complete = false
			continue
		}
		quote(p, text)
		now := &e.Rule[i]
		if now.Error == "" && ledgerSameText(text, now.Text) {
			continue
		}
		now.SignedText = text
		if now.Error != "" { // the passage's error is on the entry already
			unknown("")
		} else if e.RuleCheck != "unknown" {
			e.RuleCheck = "changed"
		}
	}
	return quoted, complete
}

// ledgerSameText compares two passages apart from line ends and trailing spaces.
func ledgerSameText(a, b string) bool {
	trim := func(s string) string {
		lines := strings.Split(s, "\n")
		for i := range lines {
			lines[i] = strings.TrimRight(lines[i], " \t\r")
		}
		return strings.TrimRight(strings.Join(lines, "\n"), "\n")
	}
	return trim(a) == trim(b)
}

// link is a `results` or `labels` path; one that is not on this machine is no error.
func (rd *ledgerReading) link(field, rel string, e *wshrpc.ResearchExperiment) *wshrpc.ResearchLink {
	if rel == "" {
		return nil
	}
	abs, err := rd.local(rel)
	missing := false
	if err == nil {
		_, err = rd.dir.Stat(filepath.FromSlash(rel))
		if errors.Is(err, fs.ErrNotExist) {
			missing, err = true, nil
		}
	}
	if err != nil {
		e.Errors = append(e.Errors, fmt.Sprintf("%s %s: %v", field, rel, err))
		return nil
	}
	return &wshrpc.ResearchLink{Path: rel, Abs: abs, Missing: missing}
}

func (rd *ledgerReading) paper(rel string) wshrpc.ResearchPaper {
	paper := wshrpc.ResearchPaper{Path: rel}
	abs, err := rd.local(rel)
	if err != nil {
		paper.Error = err.Error()
		return paper
	}
	paper.Abs = abs
	info, err := rd.dir.Stat(filepath.FromSlash(rel))
	_, known := KindOf(rel)
	switch {
	case errors.Is(err, fs.ErrNotExist) || (err == nil && info.IsDir()):
		paper.Error = "the file is missing"
	case err != nil:
		paper.Error = err.Error()
	case !known:
		paper.Error = "not .html, .htm, .tex or .md"
	}
	return paper
}

// registers answers each register's headings that no entry has, and why a register cannot be read.
func (rd *ledgerReading) registers(doc *ledgerDoc) ([]wshrpc.ResearchGap, []string) {
	gaps, problems := []wshrpc.ResearchGap{}, []string{}
	entries := map[string]bool{}
	for _, e := range doc.entries {
		entries[e.ID] = true
	}
	for _, reg := range doc.registers {
		rel := filepath.ToSlash(reg.File)
		problem := func(format string, args ...any) {
			problems = append(problems, fmt.Sprintf("register %s: ", rel)+fmt.Sprintf(format, args...))
		}
		// read before the expression is judged, so a register put right is seen
		src, err := rd.readFile(rel)
		if errors.Is(err, fs.ErrNotExist) {
			err = errors.New("the file is missing")
		}
		if err != nil {
			problem("%v", err)
			continue
		}
		heading, err := regexp.Compile(reg.Heading)
		if err != nil {
			problem("`heading` %q: %v", reg.Heading, err)
			continue
		}
		if heading.NumSubexp() < 1 {
			problem("`heading` %q has no group for the id", reg.Heading)
			continue
		}
		lines, code := passageLines(src)
		for i, line := range lines {
			m := heading.FindStringSubmatchIndex(line)
			if code[i] || m == nil || m[2] < 0 {
				continue
			}
			id := line[m[2]:m[3]]
			listed := func(g wshrpc.ResearchGap) bool { return g.Id == id && g.File == rel }
			if entries[id] || slices.Contains(reg.Ignore, id) || slices.ContainsFunc(gaps, listed) {
				continue
			}
			title := strings.TrimSpace(strings.TrimLeft(line[m[1]:], " \t.:—–-"))
			gaps = append(gaps, wshrpc.ResearchGap{Id: id, Title: title, File: rel, Line: i + 1})
		}
	}
	return gaps, problems
}
