// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package boarddrawer

import (
	"fmt"
	"strings"
	"testing"
)

const goodTable = `{"type":"table","id":"t","x":5,"y":6,"columns":["Run","Pass","Note"],` +
	`"rows":[["baseline","42%",""],["LLM"," 61% ","best"]],` +
	`"fills":[{"row":2,"col":2,"kind":"done"},{"row":1,"kind":"bad"}]}`

func TestTableNormalizes(t *testing.T) {
	a, err := ParseAnswer(answerWith(`,"add":[`+goodTable+`]`), checkScene, "", false)
	if err != nil || a.Added != 1 {
		t.Fatalf("a table counts as one entry: %+v %v", a, err)
	}
	entries := addOf(t, `[`+goodTable+`]`)
	if len(entries) != 1 {
		t.Fatalf("a table stays one entry in add: %v", entries)
	}
	e := entries[0]
	if e["type"] != "table" || e["id"] != "t" || num(e, "x") != 5 || num(e, "y") != 6 {
		t.Errorf("entry: %v", e)
	}
	rows := e["rows"].([]any)
	if len(rows) != 2 || rows[1].([]any)[1] != "61%" || rows[0].([]any)[2] != "" {
		t.Errorf("cells are trimmed and a cell may be empty: %v", rows)
	}
	fills := e["fills"].([]any)
	f0, f1 := fills[0].(map[string]any), fills[1].(map[string]any)
	if f0["fill"] != "#8ce99a" || num(f0, "row") != 2 || num(f0, "col") != 2 || f0["kind"] != "done" {
		t.Errorf("a cell fill carries its §1 hex: %v", f0)
	}
	if f1["fill"] != "#ffa8a8" || num(f1, "row") != 1 {
		t.Errorf("a row fill carries its hex: %v", f1)
	}
	if _, has := f1["col"]; has {
		t.Errorf("a whole-row fill has no col: %v", f1)
	}
	// a table with no fills has none listed
	plain := addOf(t, `[{"type":"table","id":"t","x":0,"y":0,"columns":["A"],"rows":[["x"]]}]`)[0]
	if _, has := plain["fills"]; has {
		t.Errorf("no fills: %v", plain)
	}
}

func TestTableRefusals(t *testing.T) {
	manyCols := make([]string, 11)
	for i := range manyCols {
		manyCols[i] = fmt.Sprintf(`"c%d"`, i)
	}
	manyRows := make([]string, 61)
	for i := range manyRows {
		manyRows[i] = `["x"]`
	}
	tbl := func(rest string) string { return `[{"type":"table","id":"t","x":0,"y":0,` + rest + `}]` }
	cases := []struct{ name, add, wantErr string }{
		{"no x and y", `[{"type":"table","id":"t","columns":["A"],"rows":[["x"]]}]`, `the table "t" has no x and y`},
		{"wrong types", tbl(`"columns":"A","rows":[["x"]]`), `the table "t"'s fields have the wrong types`},
		{"no columns", tbl(`"columns":[],"rows":[["x"]]`), `the table "t" has 0 columns, not 1 to 10`},
		{"11 columns", tbl(`"columns":[` + strings.Join(manyCols, ",") + `],"rows":[["x"]]`), `has 11 columns, not 1 to 10`},
		{"a column with no name", tbl(`"columns":["A"," "],"rows":[["x","y"]]`), `the table "t" has column 2 with no name`},
		{"a column that is not a string", tbl(`"columns":["A",2],"rows":[["x","y"]]`), `column 2 is not a string`},
		{"no rows", tbl(`"columns":["A"],"rows":[]`), `the table "t" has 0 rows, not 1 to 60`},
		{"61 rows", tbl(`"columns":["A"],"rows":[` + strings.Join(manyRows, ",") + `]`), `has 61 rows, not 1 to 60`},
		{"a short row", tbl(`"columns":["A","B"],"rows":[["x"]]`), `row 1 has 1 cells, but the table has 2 columns`},
		{"a long row", tbl(`"columns":["A"],"rows":[["x"],["y","z"]]`), `row 2 has 2 cells, but the table has 1 columns`},
		{"a cell that is not a string", tbl(`"columns":["A"],"rows":[[42]]`), `row 1's cell 1 is not a string`},
		{"a row that is not a list", tbl(`"columns":["A"],"rows":["x"]`), `row 1 is not a list of strings`},
		{"fill with no row", tbl(`"columns":["A"],"rows":[["x"]],"fills":[{"kind":"done"}]`), `fill 1 has no row`},
		{"fill row 0", tbl(`"columns":["A"],"rows":[["x"]],"fills":[{"row":0,"kind":"done"}]`), `fill 1 names row 0, not 1 to 1`},
		{"fill row past the end", tbl(`"columns":["A"],"rows":[["x"]],"fills":[{"row":2,"kind":"done"}]`), `fill 1 names row 2, not 1 to 1`},
		{"fill col past the end", tbl(`"columns":["A"],"rows":[["x"]],"fills":[{"row":1,"col":2,"kind":"done"}]`), `fill 1 names col 2, not 1 to 1`},
		{"fill with no kind", tbl(`"columns":["A"],"rows":[["x"]],"fills":[{"row":1}]`), `fill 1 has kind "", not one of done, bad, active, waiting`},
		{"fill with an unknown kind", tbl(`"columns":["A"],"rows":[["x"]],"fills":[{"row":1,"kind":"red"}]`), `fill 1 has kind "red"`},
		{"fill of the wrong types", tbl(`"columns":["A"],"rows":[["x"]],"fills":[{"row":"1","kind":"done"}]`), `the table "t"'s fields have the wrong types`},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			_, err := ParseAnswer(answerWith(`,"add":`+c.add), checkScene, "", false)
			if err == nil || !strings.Contains(err.Error(), c.wantErr) {
				t.Fatalf("want error containing %q, got %v", c.wantErr, err)
			}
			if !strings.HasPrefix(err.Error(), unusableHead) {
				t.Errorf("error %q must start %q", err, unusableHead)
			}
		})
	}
	// at the limits
	if got := addOf(t, tbl(`"columns":[`+strings.Join(manyCols[:10], ",")+`],"rows":[["a","b","c","d","e","f","g","h","i","j"]]`)); len(got) != 1 {
		t.Errorf("10 columns pass: %v", got)
	}
	if got := addOf(t, tbl(`"columns":["A"],"rows":[`+strings.Join(manyRows[:60], ",")+`]`)); len(got) != 1 {
		t.Errorf("60 rows pass: %v", got)
	}
}
