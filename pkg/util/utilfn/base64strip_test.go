// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package utilfn

import (
	"encoding/json"
	"testing"
)

func TestStripBase64Data(t *testing.T) {
	cases := []struct{ name, in, want string }{
		{"no image", `{"type":"user","message":{"content":"hi"}}`, `{"type":"user","message":{"content":"hi"}}`},
		{
			"image with media type first",
			`{"c":[{"type":"text","text":"see"},{"type":"image","source":{"type":"base64","media_type":"image/png","data":"iVBORw0KGgo="}}]}`,
			`{"c":[{"type":"text","text":"see"},{"type":"image","source":{"type":"base64","media_type":"image/png","data":""}}]}`,
		},
		{
			"data first, two images",
			`{"a":{"type":"base64","data":"AAAA","media_type":"image/png"},"b":{"type":"base64","data":"BBBB"}}`,
			`{"a":{"type":"base64","data":"","media_type":"image/png"},"b":{"type":"base64","data":""}}`,
		},
		{"no data key near the mark", `{"type":"base64","x":1}`, `{"type":"base64","x":1}`},
		{"an escape in the payload is left whole", `{"type":"base64","data":"AA\"BB"}`, `{"type":"base64","data":"AA\"BB"}`},
		{
			"a toolUseResult copy of a read image",
			`{"toolUseResult":{"type":"image","file":{"base64":"iVBORw0K","type":"image/png","originalSize":9}}}`,
			`{"toolUseResult":{"type":"image","file":{"base64":"","type":"image/png","originalSize":9}}}`,
		},
		{"unterminated payload", `{"type":"base64","data":"AAAA`, `{"type":"base64","data":"AAAA`},
	}
	for _, c := range cases {
		if got := string(StripBase64Data([]byte(c.in))); got != c.want {
			t.Errorf("%s:\n got %s\nwant %s", c.name, got, c.want)
		}
		if json.Valid([]byte(c.in)) && !json.Valid(StripBase64Data([]byte(c.in))) {
			t.Errorf("%s: a valid line came out invalid", c.name)
		}
	}
}

// a line with nothing to strip comes back as the same slice, not a copy
func TestStripBase64Data_noCopyWithoutImage(t *testing.T) {
	in := []byte(`{"type":"assistant","message":{"usage":{"input_tokens":3}}}`)
	if out := StripBase64Data(in); &out[0] != &in[0] {
		t.Fatal("a line with no base64 block was copied")
	}
}
