// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

func TestStepMarker(t *testing.T) {
	cases := []struct {
		name, text, want string
	}{
		{"vietnamese part", "Phần 1/3: kiến trúc và luồng sự kiện.\n\nBạn thấy ổn chưa?", "1/3"},
		{"english part", "## Part 2/4 — data model\n\nLooks right?", "2/4"},
		{"part of", "Here is part 2 of 3, the error handling.", "2/3"},
		{"bước", "**Bước 3/5:** chạy migration", "3/5"},
		{"bold count heading", "**2/3** Error handling\n\nOK?", "2/3"},
		{"parenthesised count", "(1/3) Architecture", "1/3"},
		{"heading count", "### 3/3 — testing", "3/3"},
		{"heading beats a recap", "## Part 2/3 — UI\n\nPart 1/3 was approved.", "2/3"},
		{"no marker", "Done. All tests pass.", ""},
		{"fraction in prose", "Use 1/2 cup of flour.", ""},
		{"date at line start", "10/7: shipped", ""},
		{"date in prose", "Released on 10/7, part of the plan.", ""},
		{"step past its total", "Part 4/3", ""},
		{"total too large", "Step 1/50", ""},
		{"a single part", "Part 1/1", ""},
		{"steps plural", "steps 1/3 are done", ""},
		{"phần trong", "Đây là phần 1 trong 3 của thiết kế.", "1/3"},
		{"phần trong số", "Phần 2 trong số 4: dữ liệu", "2/4"},
		{"round of", "Review round 1 of 2 is done.", "1/2"},
		{"out of", "Part 2 out of 3 — the API", "2/3"},
		{"câu hỏi", "Câu hỏi 2/5: bạn dùng Postgres hay SQLite?", "2/5"},
		{"bracketed count", "[1/4] Khung sidebar", "1/4"},
		{"zero-padded date", "Chạy lại vòng 05/10, phần còn lại giữ nguyên.", ""},
		{"zero-padded heading date", "## 05/10 — kết quả", ""},
		{"bare part heading", "## Phần 2 — dữ liệu\n\nỔn chưa?", "2"},
		{"bare bold part", "**Phần 1:** khung sidebar\n\nBạn thấy sao?", "1"},
		{"bare part line", "Part 3: the API\n\nLooks right?", "3"},
		{"bare part with a total elsewhere", "## Phần 2\n\nĐây là phần 2 trong 4.", "2/4"},
		{"bare part in prose", "Xem lại phần 2 ở trên nhé.", ""},
		{"every part of a document", "## Phần 1\nkhung\n## Phần 2\ndữ liệu\n## Phần 3\nlỗi", ""},
		{"one part named twice", "## Phần 2\n\nPhần 2: chốt lại", "2"},
		{"instruction steps", "Step 1: install\nBước 2: chạy", ""},
		{"zero-padded bare part", "## Phần 05", ""},
		{"bare part past the cap", "## Part 40", ""},
		{"a quoted example", `Chỉ khi agent không chờ trả lời một phần (kiểu "Phần 2/4").`, ""},
		{"a curly-quoted example", "Một câu hỏi như “Phần 1/4 ổn chưa?” cũng tính.", ""},
		{"a code example", "Bộ đọc bắt `Phần 2/4` và `phần 1 trong 3`.", ""},
		{"a real part beside a quoted one", `Phần 3/4: lỗi. Lần trước mình viết "Phần 2/4" nhầm.`, "3/4"},
	}
	for _, c := range cases {
		if got := stepMarker(c.text); got != c.want {
			t.Errorf("%s: stepMarker(%q) = %q, want %q", c.name, c.text, got, c.want)
		}
	}
}

func TestLastAssistantText(t *testing.T) {
	prompt := `{"type":"user","message":{"content":"design the event flow"}}`
	toolResult := `{"type":"user","message":{"content":[{"type":"tool_result","content":"ok"}]}}`
	tool := `{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Read"}]}}`
	part1 := `{"type":"assistant","message":{"content":[{"type":"text","text":"Phần 1/3: kiến trúc"}]}}`
	part2 := `{"type":"assistant","message":{"content":[{"type":"text","text":"Phần 2/3: lỗi"}]}}`

	if got := lastAssistantText([]string{prompt, tool, toolResult, part1}); got != "Phần 1/3: kiến trúc" {
		t.Errorf("turn ending on text = %q", got)
	}
	if got := lastAssistantText([]string{prompt, part1, toolResult, part2}); got != "Phần 2/3: lỗi" {
		t.Errorf("a tool result does not start a turn = %q", got)
	}
	if got := lastAssistantText([]string{prompt, part1, prompt, tool, toolResult}); got != "" {
		t.Errorf("a turn that ended on tools carried the last turn's text = %q", got)
	}
}

func TestReadLastStopQuestion(t *testing.T) {
	prompt := `{"type":"user","message":{"content":"read the numbers"}}`
	toolResult := `{"type":"user","message":{"content":[{"type":"tool_result","content":"ok"}]}}`
	tool := `{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Read"}]}}`
	text := func(s string) string {
		return `{"type":"assistant","message":{"content":[{"type":"text","text":"` + s + `"}]}}`
	}
	cases := []struct {
		name  string
		lines []string
		want  bool
	}{
		{"ends on a prose question", []string{prompt, tool, toolResult, text(`Số đã có.\n\nEm giữ P hay bỏ P?`)}, true},
		{"a question in bold", []string{prompt, text(`Xong.\n\n**Commit luôn không?**`)}, true},
		{"ends on a statement", []string{prompt, text(`Đã commit. Có câu hỏi nào không? Không cần trả lời.`)}, false},
		{"a question inside a code block only", []string{prompt, text("Chạy:\n\n```\nok?\n```")}, false},
		{"a turn that ended on tools", []string{prompt, text(`Em chọn A hay B?`), prompt, tool, toolResult}, false},
		{"the step and the question together", []string{prompt, text(`Phần 1/3: khung.\n\nỔn chưa?`)}, true},
	}
	dir := t.TempDir()
	for i, c := range cases {
		path := filepath.Join(dir, "q"+strconv.Itoa(i)+".jsonl")
		if err := os.WriteFile(path, []byte(strings.Join(c.lines, "\n")+"\n"), 0o644); err != nil {
			t.Fatal(err)
		}
		if _, got := readLastStop(path); got != c.want {
			t.Errorf("%s: question = %v, want %v", c.name, got, c.want)
		}
	}
	path := filepath.Join(dir, "q-step.jsonl")
	_ = os.WriteFile(path, []byte(prompt+"\n"+text(`Phần 1/3: khung.\n\nỔn chưa?`)+"\n"), 0o644)
	if step, _ := readLastStop(path); step != "1/3" {
		t.Errorf("readLastStop step = %q, want 1/3", step)
	}
}

func TestReadLastStepAsk(t *testing.T) {
	prompt := `{"type":"user","message":{"content":"design the sidebar"}}`
	design := `{"type":"assistant","message":{"content":[{"type":"text","text":"Phần 2/4: ba panel, mỗi panel một nguồn."}]}}`
	plain := `{"type":"assistant","message":{"content":[{"type":"text","text":"Đây là khung sidebar."}]}}`
	ask := func(q string) string {
		return `{"type":"assistant","message":{"content":[{"type":"tool_use","name":"AskUserQuestion","input":{"questions":[{"header":"Khung","question":"` + q + `"}]}}]}}`
	}
	cases := []struct {
		name  string
		lines []string
		want  string
	}{
		{"the ask names it", []string{prompt, plain, ask("Phần 1/4 (khung sidebar) ổn chưa?")}, "1/4"},
		{"the message before the ask names it", []string{prompt, design, ask("Ổn chưa?")}, "2/4"},
		{"an ask before a later message is not the stop", []string{prompt, ask("Phần 1/4 ổn chưa?"), plain}, ""},
		{"an earlier turn's ask", []string{prompt, ask("Phần 1/4 ổn chưa?"), prompt, plain}, ""},
	}
	dir := t.TempDir()
	for i, c := range cases {
		path := filepath.Join(dir, strconv.Itoa(i)+".jsonl")
		if err := os.WriteFile(path, []byte(strings.Join(c.lines, "\n")+"\n"), 0o644); err != nil {
			t.Fatal(err)
		}
		if got := readLastStep(path); got != c.want {
			t.Errorf("%s: readLastStep = %q, want %q", c.name, got, c.want)
		}
	}

	input := []byte(`{"questions":[{"header":"Chốt","question":"Phần 4/4 ổn chưa?"}]}`)
	if got := askStep(input, ""); got != "4/4" {
		t.Errorf("askStep from the input = %q, want 4/4", got)
	}
	path := filepath.Join(dir, "fallback.jsonl")
	_ = os.WriteFile(path, []byte(prompt+"\n"+design+"\n"), 0o644)
	if got := askStep([]byte(`{"questions":[{"header":"OK","question":"Ổn chưa?"}]}`), path); got != "2/4" {
		t.Errorf("askStep falls back to the transcript = %q, want 2/4", got)
	}
}
