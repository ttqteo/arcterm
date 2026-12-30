// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package council

import (
	"encoding/json"
	"fmt"
	"slices"
	"sort"
	"strings"
	"unicode/utf8"
)

// Each parser takes the model's whole reply, finds the JSON in it and reads the shape prompts.go asks for. The
// parsers set no Id, Author, Ts or At: the runner owns those.

// noEvidenceNote is the note on the weak chip a round 1 proposal gets when it cites nothing.
const noEvidenceNote = "cites no evidence"

// Round2Stance is one expert's position on another expert's proposal. Builds is a Brainstorm's "builds on it": Reason
// then holds what the expert adds to the idea.
type Round2Stance struct {
	ProposalId string
	Stance     CouncilStance
	Reason     string
	Evidence   []CouncilEvidence
	Builds     bool
}

// Round2Revision is an expert's change to one of its own proposals; Withdraw leaves Title and Argument empty.
// Change is the expert's one line on what it changed and why (with Withdraw, why it withdrew), and may be empty.
type Round2Revision struct {
	ProposalId string
	Withdraw   bool
	Title      string
	Argument   string
	Change     string
}

// Answer is an expert's answer to one of the person's replies. Stance is empty when the expert does not take one.
type Answer struct {
	ReplyId  string
	Text     string
	Stance   CouncilStance
	Evidence []CouncilEvidence
	Asks     []string // replies the person might send next (cleanReplyAsks); none for an answer with no words
}

// MaxReplyAsks is how many replies to send next an answer suggests; maxAskRunes is the longest one kept.
const (
	MaxReplyAsks = 3
	maxAskRunes  = 120
)

// cleanReplyAsks keeps an answer's suggestions that are worth a chip: trimmed, non-empty, not over maxAskRunes, each once,
// at most MaxReplyAsks.
func cleanReplyAsks(in []string) []string {
	var out []string
	for _, a := range in {
		a = strings.Join(strings.Fields(a), " ")
		if a == "" || utf8.RuneCountInString(a) > maxAskRunes || slices.Contains(out, a) {
			continue
		}
		out = append(out, a)
		if len(out) == MaxReplyAsks {
			break
		}
	}
	return out
}

// Round2Result is everything an expert's round 2 reply holds.
type Round2Result struct {
	Stances   []Round2Stance
	Revisions []Round2Revision
	Answers   []Answer
	Picks     []string // up to maxPicks proposal ids, best first; applyRound2 checks them
}

// maxPicks is how many of the others' proposals an expert names in round 2.
const maxPicks = 3

// maxDirections is how many directions a report holds in full: five findings for a Review, three ideas worth trying for a
// Brainstorm. The rest of a Review's go under Also raised, one line each.
func maxDirections(c *Council) int {
	if isBrainstorm(c) {
		return 3
	}
	return 5
}

// MaxAsks is how many questions to ask next a report suggests.
const MaxAsks = 3

// WeakNote is the coordinator's remark that a claim does not hold up. Ref names a proposal id, a reply id or an
// evidence ref; MarkWeak applies it.
type WeakNote struct {
	Ref  string `json:"ref"`
	Note string `json:"note"`
}

// evidenceList reads evidence as the prompts ask for it, [{"ref": "path:line", "quote": "the line's text"}], and also as
// bare strings, which models write often enough that failing the whole reply over it would only cost a retry. A quote is
// what the citation check looks for at or near the line; a bare string has none.
type evidenceList []CouncilEvidence

func (l *evidenceList) UnmarshalJSON(b []byte) error {
	var raw []json.RawMessage
	if err := json.Unmarshal(b, &raw); err != nil {
		return err
	}
	out := make([]CouncilEvidence, 0, len(raw))
	for _, r := range raw {
		var ref, quote string
		if err := json.Unmarshal(r, &ref); err != nil {
			var obj struct {
				Ref   string `json:"ref"`
				Quote string `json:"quote"`
			}
			if err := json.Unmarshal(r, &obj); err != nil {
				return fmt.Errorf("evidence item is neither a string nor an object: %s", r)
			}
			ref, quote = obj.Ref, obj.Quote
		}
		if ref = strings.TrimSpace(ref); ref != "" { // an item that cites nothing is no evidence
			out = append(out, CouncilEvidence{Ref: ref, Quote: strings.TrimSpace(quote)})
		}
	}
	*l = out
	return nil
}

// verifyList reads a proposal's "verify" requests: [{"command": "go test ./pkg/x -run TestY", "expect": "fail", "why":
// "one line"}]. It is the most optional field of a round 1 reply, so it is read leniently: a list that is not a list, an
// item that is not an object or whose fields are the wrong kind, a request with no command, and one whose expect is
// neither pass nor fail (a result with nothing to be judged against labels nothing) are each left out, and the reply
// stands. What is kept is a request with State empty; Go runs it later and caps an expert at two commands there.
type verifyList []CouncilRun

func (l *verifyList) UnmarshalJSON(b []byte) error {
	*l = nil
	var raw []json.RawMessage
	if err := json.Unmarshal(b, &raw); err != nil {
		return nil
	}
	var out []CouncilRun
	for _, r := range raw {
		var obj struct {
			Command string `json:"command"`
			Expect  string `json:"expect"`
			Why     string `json:"why"`
		}
		if err := json.Unmarshal(r, &obj); err != nil {
			continue
		}
		run := CouncilRun{
			Command: strings.TrimSpace(obj.Command),
			Expect:  strings.ToLower(strings.TrimSpace(obj.Expect)),
			Why:     strings.TrimSpace(obj.Why),
		}
		if run.Command == "" || (run.Expect != RunPass && run.Expect != RunFail) {
			continue
		}
		out = append(out, run)
	}
	*l = out
	return nil
}

// figureList reads a proposal's "figures": [{"value": "300", "measures": "what it measures", "ref": "path:line", "quote":
// "the line's text", "group": "the set it is read with", "of": "the whole it is part of", "was": "its earlier value",
// "limit": "its threshold", "bound": "max" or "min", "unit": "what it counts in", "at": "when it holds"}] (all but the
// first four optional). Like "verify" it is optional and read leniently, so a reply is never failed over it: a list that is
// not a list, an item that is not an object, and an entry with no value or no ref (Go cannot check a number that has no
// place) are each left out, each field is trimmed, and a value or other field written as a bare number reads as its text.
// What is kept has no verdict: ApplyChecks gives it one.
type figureList []CouncilFigure

func (l *figureList) UnmarshalJSON(b []byte) error {
	*l = nil
	var raw []json.RawMessage
	if err := json.Unmarshal(b, &raw); err != nil {
		return nil
	}
	var out []CouncilFigure
	for _, r := range raw {
		var obj struct {
			Value    json.RawMessage `json:"value"`
			Measures json.RawMessage `json:"measures"`
			Ref      json.RawMessage `json:"ref"`
			Quote    json.RawMessage `json:"quote"`
			Group    json.RawMessage `json:"group"`
			Of       json.RawMessage `json:"of"`
			Was      json.RawMessage `json:"was"`
			Limit    json.RawMessage `json:"limit"`
			Bound    json.RawMessage `json:"bound"`
			Unit     json.RawMessage `json:"unit"`
			At       json.RawMessage `json:"at"`
		}
		if err := json.Unmarshal(r, &obj); err != nil {
			continue
		}
		f := CouncilFigure{
			Value: plainText(obj.Value), Measures: plainText(obj.Measures), Ref: plainText(obj.Ref), Quote: plainText(obj.Quote),
			Group: collapseSpace(plainText(obj.Group)), Of: plainText(obj.Of), Was: plainText(obj.Was),
			Limit: plainText(obj.Limit), Bound: strings.ToLower(plainText(obj.Bound)), Unit: collapseSpace(plainText(obj.Unit)),
			At: collapseSpace(plainText(obj.At)),
		}
		if f.Value == "" || f.Ref == "" {
			continue
		}
		out = append(out, f)
	}
	*l = out
	return nil
}

// plainText is a JSON string trimmed, or a JSON number as it was written, and "" for anything else (null, a missing field).
func plainText(raw json.RawMessage) string {
	var s string
	if err := json.Unmarshal(raw, &s); err == nil {
		return strings.TrimSpace(s)
	}
	var n json.Number
	if err := json.Unmarshal(raw, &n); err == nil {
		return n.String()
	}
	return ""
}

// pathList reads a direction's "files", the project paths its task changes: a list of strings, trimmed with the empty ones
// dropped, or one path written as a bare string. Anything else reads as none; the reply stands.
type pathList []string

func (l *pathList) UnmarshalJSON(b []byte) error {
	*l = nil
	var out []string
	add := func(s string) {
		if s = strings.TrimSpace(s); s != "" {
			out = append(out, s)
		}
	}
	var one string
	if err := json.Unmarshal(b, &one); err == nil {
		add(one)
	} else {
		var raw []json.RawMessage
		if err := json.Unmarshal(b, &raw); err != nil {
			return nil
		}
		for _, r := range raw {
			var s string
			if err := json.Unmarshal(r, &s); err == nil {
				add(s)
			}
		}
	}
	*l = out
	return nil
}

// directionKind is a direction's "kind" as one of the Task* values: case and spaces folded, and any other word, an empty one
// included, reads as none.
func directionKind(s string) string {
	switch k := strings.ToLower(strings.TrimSpace(s)); k {
	case TaskNew, TaskEdit, TaskDecision:
		return k
	}
	return ""
}

// extractJSON returns the JSON the model ended its reply with: the last ```json fence, or, when the reply has no such
// fence, the last top-level object that is valid JSON.
func extractJSON(reply string) ([]byte, bool) {
	if b, ok := lastJSONFence(reply); ok {
		return b, true
	}
	return lastObject(reply)
}

// lastJSONFence returns the body of the last ```json fence. A fence the reply never closed (it was cut off) counts to
// the end of the text; the caller then sees invalid JSON and says so.
func lastJSONFence(reply string) ([]byte, bool) {
	var (
		last   []string
		cur    []string
		inJSON bool
		inFree bool // inside a fence of another language
		found  bool
	)
	for line := range strings.SplitSeq(reply, "\n") {
		t := strings.TrimSpace(line)
		switch {
		case !inJSON && !inFree && strings.HasPrefix(t, "```"):
			if strings.EqualFold(strings.TrimSpace(strings.TrimPrefix(t, "```")), "json") {
				inJSON, cur = true, nil
			} else {
				inFree = true
			}
		case inFree && t == "```":
			inFree = false
		case inJSON && t == "```":
			inJSON, found, last = false, true, cur
		case inJSON:
			cur = append(cur, line)
		}
	}
	if inJSON {
		found, last = true, cur
	}
	if !found {
		return nil, false
	}
	return []byte(strings.Join(last, "\n")), true
}

// lastObject scans left to right, reads a JSON object wherever a `{` starts one and skips past it, so what it keeps
// is the last top-level object and a stray brace in the prose is passed over.
func lastObject(reply string) ([]byte, bool) {
	var last []byte
	for i := 0; i < len(reply); i++ {
		if reply[i] != '{' {
			continue
		}
		dec := json.NewDecoder(strings.NewReader(reply[i:]))
		var raw json.RawMessage
		if err := dec.Decode(&raw); err == nil {
			last = raw
			i += int(dec.InputOffset()) - 1
			continue
		}
		// an object whose strings hold raw line breaks or tabs: read it repaired, and skip the original bytes it spans
		fixed, at := escapeControls(reply[i:])
		dec = json.NewDecoder(strings.NewReader(fixed))
		if err := dec.Decode(&raw); err != nil {
			continue
		}
		last = raw
		i += at[dec.InputOffset()] - 1
	}
	return last, last != nil
}

// escapeControls returns s with each raw control character inside a JSON string (a line break, a tab: models write them
// in long text fields, and encoding/json rejects them) written as its escape, and, for each byte of the result and its
// end, the offset in s it came from. A backslash a model left single in a LaTeX formula (mathRule) is doubled too: one
// before a character no JSON escape starts with (`\alpha`, `\sum`, `\underline`), which encoding/json rejects, and one
// before f or b and a letter (`\frac`, `\beta`), which it would read as a form feed or a backspace; `\theta` and
// `\nabla` read as a tab and a line break, and only the prompt's doubled backslash saves them. Outside strings nothing
// changes.
func escapeControls(s string) (string, []int) {
	var b strings.Builder
	at := make([]int, 0, len(s)+1)
	put := func(text string, from int) {
		b.WriteString(text)
		for range len(text) {
			at = append(at, from)
		}
	}
	inStr, esc := false, false
	for i := 0; i < len(s); i++ {
		c := s[i]
		switch {
		case !inStr:
			inStr = c == '"'
		case esc:
			esc = false
		case c == '\\':
			if latexBackslash(s, i) {
				put(`\\`, i)
				continue
			}
			esc = true
		case c == '"':
			inStr = false
		case c < 0x20:
			switch c {
			case '\n':
				put(`\n`, i)
			case '\r':
				put(`\r`, i)
			case '\t':
				put(`\t`, i)
			default:
				put(fmt.Sprintf(`\u%04x`, c), i)
			}
			continue
		}
		put(s[i:i+1], i)
	}
	at = append(at, len(s))
	return b.String(), at
}

// latexBackslash reports whether the backslash at s[i], inside a JSON string, is a LaTeX command's left single rather
// than an escape (escapeControls)
func latexBackslash(s string, i int) bool {
	if i+1 >= len(s) {
		return false
	}
	switch n := s[i+1]; n {
	case '"', '\\', '/', 'n', 'r', 't':
		return false
	case 'f', 'b':
		return i+2 < len(s) && isASCIILetter(s[i+2])
	case 'u':
		if i+5 >= len(s) {
			return true
		}
		for _, h := range s[i+2 : i+6] {
			if !strings.ContainsRune("0123456789abcdefABCDEF", h) {
				return true
			}
		}
		return false
	}
	return true
}

func isASCIILetter(c byte) bool {
	return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')
}

// decodeReply finds the reply's JSON and decodes it into v. what names the round for the error. It reads the repaired
// JSON first (escapeControls): a raw line break inside a string is the usual slip, and a `\frac` left single is valid
// JSON that would decode wrong; a reply that fails both ways reports the original's error.
func decodeReply(reply, what string, v any) error {
	b, ok := extractJSON(reply)
	if !ok {
		return fmt.Errorf("%s reply has no JSON block", what)
	}
	if fixed, _ := escapeControls(string(b)); fixed != string(b) && json.Unmarshal([]byte(fixed), v) == nil {
		return nil
	}
	if err := json.Unmarshal(b, v); err != nil {
		return fmt.Errorf("%s reply: %w", what, err)
	}
	return nil
}

// DecodeReply is decodeReply for a caller outside the council that asks a model for JSON (the research paper check).
func DecodeReply(reply, what string, v any) error {
	return decodeReply(reply, what, v)
}

func parseStance(word string) (CouncilStance, error) {
	switch s := CouncilStance(strings.ToLower(strings.TrimSpace(word))); s {
	case StanceAccept, StanceChallenge, StanceOppose:
		return s, nil
	}
	return "", fmt.Errorf("unknown stance %q", word)
}

// ParseRound1 reads a round 1 reply into the expert's proposals and its overall view. A proposal that cites no
// evidence gets one weak chip saying so; the runner takes that chip off a Brainstorm's ideas, which need none. A
// proposal's wild flag is a Brainstorm's, and the runner clears it in a Review. A proposal's verify list becomes its
// Runs, each a request with State empty; a Brainstorm asks for none, and the runner clears any it is given. A proposal's
// checker and checkwhy are the seat its author named to check it and why, as written: the runner settles the seat. A
// proposal's figures (figureList) are kept as written, with no verdict; the Brainstorm shapes ask for none, and the
// council's figures are only ever derived from a Review's (ApplyChecks).
func ParseRound1(reply string) ([]CouncilProposal, string, error) {
	const what = "round 1"
	var r struct {
		Overview  string `json:"overview"`
		Proposals *[]struct {
			Title    string       `json:"title"`
			Argument string       `json:"argument"`
			Evidence evidenceList `json:"evidence"`
			Figures  figureList   `json:"figures"`
			Verify   verifyList   `json:"verify"`
			Wild     bool         `json:"wild"`
			Checker  string       `json:"checker"`
			CheckWhy string       `json:"checkwhy"`
			Zone     string       `json:"zone"`
		} `json:"proposals"`
	}
	if err := decodeReply(reply, what, &r); err != nil {
		return nil, "", err
	}
	if r.Proposals == nil {
		return nil, "", fmt.Errorf("%s reply has no proposals field", what)
	}
	out := make([]CouncilProposal, 0, len(*r.Proposals))
	for i, p := range *r.Proposals {
		if strings.TrimSpace(p.Title) == "" {
			return nil, "", fmt.Errorf("%s reply: proposal %d has no title", what, i+1)
		}
		ev := []CouncilEvidence(p.Evidence)
		if len(ev) == 0 {
			ev = []CouncilEvidence{{Weak: true, Note: noEvidenceNote}}
		}
		out = append(out, CouncilProposal{
			Title:    strings.TrimSpace(p.Title),
			Argument: strings.TrimSpace(p.Argument),
			Evidence: ev,
			Figures:  []CouncilFigure(p.Figures),
			Runs:     []CouncilRun(p.Verify),
			Wild:     p.Wild,
			Checker:  strings.TrimSpace(p.Checker),
			CheckWhy: strings.TrimSpace(p.CheckWhy),
			Zone:     strings.TrimSpace(p.Zone),
		})
	}
	return out, strings.TrimSpace(r.Overview), nil
}

// answerEntry is the wire form of an Answer, shared by round 2 and the answers pass.
type answerEntry struct {
	ReplyId  string       `json:"replyid"`
	Text     string       `json:"text"`
	Stance   string       `json:"stance"`
	Evidence evidenceList `json:"evidence"`
	Asks     []string     `json:"asks"`
}

func convertAnswers(what string, in []answerEntry) ([]Answer, error) {
	out := make([]Answer, 0, len(in))
	for _, a := range in {
		if strings.TrimSpace(a.ReplyId) == "" {
			return nil, fmt.Errorf("%s reply: an answer needs a replyid", what)
		}
		ans := Answer{ReplyId: strings.TrimSpace(a.ReplyId), Text: strings.TrimSpace(a.Text), Evidence: a.Evidence}
		if ans.Text != "" {
			ans.Asks = cleanReplyAsks(a.Asks)
		}
		if strings.TrimSpace(a.Stance) != "" {
			s, err := parseStance(a.Stance)
			if err != nil {
				return nil, fmt.Errorf("%s reply: answer to %s: %w", what, ans.ReplyId, err)
			}
			ans.Stance = s
		}
		// an answer with no words agrees with the answer another seat gave first; a doubt or an objection needs its words
		if ans.Text == "" && ans.Stance != "" && ans.Stance != StanceAccept {
			return nil, fmt.Errorf("%s reply: the %s answering %s has no text", what, ans.Stance, ans.ReplyId)
		}
		out = append(out, ans)
	}
	return out, nil
}

// ParseRound2 reads a cross-review reply: a stance on each proposal reviewed, revisions of the expert's own, and
// answers to the person's replies. Only the stances field is required. A stance's builds flag is a Brainstorm's.
func ParseRound2(reply string) (Round2Result, error) {
	const what = "round 2"
	var r struct {
		Stances *[]struct {
			ProposalId string       `json:"proposalid"`
			Stance     string       `json:"stance"`
			Reason     string       `json:"reason"`
			Evidence   evidenceList `json:"evidence"`
			Builds     bool         `json:"builds"`
		} `json:"stances"`
		Revisions []struct {
			ProposalId string `json:"proposalid"`
			Withdraw   bool   `json:"withdraw"`
			Title      string `json:"title"`
			Argument   string `json:"argument"`
			Change     string `json:"change"`
		} `json:"revisions"`
		Answers []answerEntry `json:"answers"`
		Picks   []string      `json:"picks"`
	}
	if err := decodeReply(reply, what, &r); err != nil {
		return Round2Result{}, err
	}
	if r.Stances == nil {
		return Round2Result{}, fmt.Errorf("%s reply has no stances field", what)
	}
	res := Round2Result{
		Stances:   make([]Round2Stance, 0, len(*r.Stances)),
		Revisions: make([]Round2Revision, 0, len(r.Revisions)),
	}
	for _, s := range *r.Stances {
		if strings.TrimSpace(s.ProposalId) == "" {
			return Round2Result{}, fmt.Errorf("%s reply: a stance has no proposalid", what)
		}
		stance, err := parseStance(s.Stance)
		if err != nil {
			return Round2Result{}, fmt.Errorf("%s reply: stance on %s: %w", what, s.ProposalId, err)
		}
		res.Stances = append(res.Stances, Round2Stance{
			ProposalId: strings.TrimSpace(s.ProposalId),
			Stance:     stance,
			Reason:     strings.TrimSpace(s.Reason),
			Evidence:   s.Evidence,
			Builds:     s.Builds,
		})
	}
	for _, rv := range r.Revisions {
		if strings.TrimSpace(rv.ProposalId) == "" {
			return Round2Result{}, fmt.Errorf("%s reply: a revision has no proposalid", what)
		}
		out := Round2Revision{ProposalId: strings.TrimSpace(rv.ProposalId), Withdraw: rv.Withdraw, Change: strings.TrimSpace(rv.Change)}
		if !rv.Withdraw {
			out.Title, out.Argument = strings.TrimSpace(rv.Title), strings.TrimSpace(rv.Argument)
			if out.Title == "" && out.Argument == "" {
				return Round2Result{}, fmt.Errorf("%s reply: revision of %s changes nothing and does not withdraw it", what, out.ProposalId)
			}
		}
		res.Revisions = append(res.Revisions, out)
	}
	answers, err := convertAnswers(what, r.Answers)
	if err != nil {
		return Round2Result{}, err
	}
	res.Answers = answers
	for _, id := range r.Picks {
		if id = strings.TrimSpace(id); id != "" && !slices.Contains(res.Picks, id) && len(res.Picks) < maxPicks {
			res.Picks = append(res.Picks, id)
		}
	}
	return res, nil
}

// ParseAnswers reads one expert's answers to the person's replies: the pass after the synthesis, and a follow-up.
func ParseAnswers(reply string) ([]Answer, error) {
	const what = "answers"
	var r struct {
		Answers *[]answerEntry `json:"answers"`
	}
	if err := decodeReply(reply, what, &r); err != nil {
		return nil, err
	}
	if r.Answers == nil {
		return nil, fmt.Errorf("%s reply has no answers field", what)
	}
	return convertAnswers(what, *r.Answers)
}

// ParseSynthesis reads the coordinator's round 3 reply into the Summary (its At left for the runner) and the weak
// notes. Directions come back ranked 1..n. The shapes ask for no stances, agreed flags or outcomes (fill.go writes
// them), but a reply that holds them, an older model's or a test's, is read: a direction's Agreed is the coordinator's
// word, or, when it gave none, true when no expert it names challenges or opposes it. A Brainstorm's reply adds the wild
// ideas kept aside, numbered 1..n; a kept idea with no title is skipped, since it names nothing.
func ParseSynthesis(reply string) (CouncilSummary, []WeakNote, error) {
	const what = "round 3"
	var r struct {
		Text       string `json:"text"`
		Directions *[]struct {
			Rank      int               `json:"rank"`
			Title     string            `json:"title"`
			Reasoning string            `json:"reasoning"`
			FirstStep string            `json:"firststep"`
			Task      string            `json:"task"`
			Why       string            `json:"why"`
			Kind      string            `json:"kind"`
			Files     pathList          `json:"files"`
			From      []string          `json:"from"`
			Stances   map[string]string `json:"stances"`
			Agreed    *bool             `json:"agreed"`
		} `json:"directions"`
		Kept []struct {
			Title     string   `json:"title"`
			Reasoning string   `json:"reasoning"`
			From      []string `json:"from"`
		} `json:"kept"`
		Outcomes map[string]string `json:"outcomes"`
		Answer   string            `json:"answer"`
		Asks     []CouncilAsk      `json:"asks"`
		Weak     []WeakNote        `json:"weak"`
	}
	if err := decodeReply(reply, what, &r); err != nil {
		return CouncilSummary{}, nil, err
	}
	if r.Directions == nil {
		return CouncilSummary{}, nil, fmt.Errorf("%s reply has no directions field", what)
	}
	dirs := make([]CouncilDirection, 0, len(*r.Directions))
	ranked := true
	for i, d := range *r.Directions {
		if strings.TrimSpace(d.Title) == "" {
			return CouncilSummary{}, nil, fmt.Errorf("%s reply: direction %d has no title", what, i+1)
		}
		if d.Rank <= 0 {
			ranked = false
		}
		out := CouncilDirection{
			Rank:      d.Rank,
			Title:     strings.TrimSpace(d.Title),
			Reasoning: strings.TrimSpace(d.Reasoning),
			FirstStep: strings.TrimSpace(d.FirstStep),
			Task:      strings.TrimSpace(d.Task),
			Why:       strings.TrimSpace(d.Why),
			Kind:      directionKind(d.Kind),
			Files:     []string(d.Files),
			From:      append([]string{}, d.From...),
			Stances:   map[string]CouncilStance{},
		}
		split := false
		for expert, word := range d.Stances {
			s, err := parseStance(word)
			if err != nil {
				return CouncilSummary{}, nil, fmt.Errorf("%s reply: direction %q, %s: %w", what, out.Title, expert, err)
			}
			out.Stances[expert] = s
			split = split || s != StanceAccept
		}
		out.Agreed = !split
		if d.Agreed != nil {
			out.Agreed = *d.Agreed
		}
		dirs = append(dirs, out)
	}
	if ranked {
		sort.SliceStable(dirs, func(i, j int) bool { return dirs[i].Rank < dirs[j].Rank })
	}
	for i := range dirs {
		dirs[i].Rank = i + 1
	}
	outcomes := r.Outcomes
	if outcomes == nil {
		outcomes = map[string]string{}
	}
	var weak []WeakNote
	for _, w := range r.Weak {
		if w.Ref = strings.TrimSpace(w.Ref); w.Ref != "" {
			w.Note = strings.TrimSpace(w.Note)
			weak = append(weak, w)
		}
	}
	var kept []CouncilDirection
	for _, k := range r.Kept {
		title := strings.TrimSpace(k.Title)
		if title == "" {
			continue
		}
		kept = append(kept, CouncilDirection{
			Rank:      len(kept) + 1,
			Title:     title,
			Reasoning: strings.TrimSpace(k.Reasoning),
			From:      append([]string{}, k.From...),
			Stances:   map[string]CouncilStance{},
		})
	}
	var asks []CouncilAsk
	for _, a := range r.Asks {
		if text := strings.TrimSpace(a.Text); text != "" {
			asks = append(asks, CouncilAsk{Text: text, To: strings.TrimSpace(a.To)})
		}
	}
	return CouncilSummary{Text: strings.TrimSpace(r.Text), Directions: dirs, Kept: kept, Outcomes: outcomes, Answer: strings.TrimSpace(r.Answer), Asks: asks}, weak, nil
}

// PlainReply is what a live agent's answer becomes when it holds none of the JSON the round asks for: its own words, the
// prose it wrote before a JSON block that did not read, or the whole text when it wrote none. A live agent is not held to
// the shape the way a fresh call is, so what it said is heard as one plain reply to the council rather than failed.
func PlainReply(reply string) string {
	text := strings.TrimSpace(reply)
	offset := 0
	for line := range strings.SplitSeq(text, "\n") {
		if t := strings.TrimSpace(line); strings.HasPrefix(t, "```") && strings.EqualFold(strings.TrimSpace(strings.TrimPrefix(t, "```")), "json") {
			if prose := strings.TrimSpace(text[:offset]); prose != "" {
				return prose
			}
			break
		}
		offset += len(line) + 1
	}
	return text
}

// MarkWeak applies the synthesis's weak notes to c. A note whose ref is the ref of some evidence marks that evidence
// weak; one whose ref is a proposal or reply id adds a weak chip to it. A ref that matches nothing is skipped, and
// so is a note already on the claim, so applying the same notes again changes nothing.
func MarkWeak(c *Council, notes []WeakNote) {
	for _, n := range notes {
		if markEvidence(c, n) {
			continue
		}
		for i := range c.Proposals {
			if p := &c.Proposals[i]; p.Id == n.Ref {
				p.Evidence = addWeak(p.Evidence, n.Note)
			}
		}
		for i := range c.Replies {
			if r := &c.Replies[i]; r.Id == n.Ref {
				r.Evidence = addWeak(r.Evidence, n.Note)
			}
		}
	}
}

func markEvidence(c *Council, n WeakNote) bool {
	hit := false
	mark := func(ev []CouncilEvidence) {
		for i := range ev {
			if ev[i].Ref == n.Ref {
				ev[i].Weak, ev[i].Note, hit = true, n.Note, true
			}
		}
	}
	for i := range c.Proposals {
		mark(c.Proposals[i].Evidence)
	}
	for i := range c.Replies {
		mark(c.Replies[i].Evidence)
	}
	return hit
}

func addWeak(ev []CouncilEvidence, note string) []CouncilEvidence {
	for _, e := range ev {
		if e.Weak && e.Note == note {
			return ev
		}
	}
	return append(ev, CouncilEvidence{Weak: true, Note: note})
}
