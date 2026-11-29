// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package utilfn

import "bytes"

var (
	base64SourceMark = []byte(`"type":"base64",`)
	base64DataMark   = []byte(`"data":"`)
	// Claude Code's toolUseResult copy of a Read image: "file":{"base64":"…","type":"image/png",…}
	base64KeyMark = []byte(`"base64":"`)
)

// base64MarkReach is how far past `"type":"base64",` the `"data":"` key may start (a "media_type" can come between).
const base64MarkReach = 96

// StripBase64Data empties every base64 payload in a JSON line, keeping the block around it, so the line still says an
// image was there: the data of a base64 source block ({"type":"base64",…,"data":"…"}, how a transcript holds a pasted
// or screenshot image, or a PDF), and a "base64" value (the toolUseResult copy Claude Code writes of an image it read).
// Image data was a fifth of a Claude transcript corpus and over half of its largest file, and nothing that scans them
// for sessions or usage reads it. A line with no payload is returned as it is, not copied; a payload with an escape in
// it is left whole, since cutting it could break the JSON.
func StripBase64Data(line []byte) []byte {
	out := stripPayloads(line, func(rest []byte) int {
		i := bytes.Index(rest, base64SourceMark)
		if i < 0 {
			return -1
		}
		after := i + len(base64SourceMark)
		j := bytes.Index(rest[after:min(len(rest), after+base64MarkReach)], base64DataMark)
		if j < 0 {
			return -(after + 2) // no data key near this mark: look again past it
		}
		return after + j + len(base64DataMark)
	})
	return stripPayloads(out, func(rest []byte) int {
		i := bytes.Index(rest, base64KeyMark)
		if i < 0 {
			return -1
		}
		return i + len(base64KeyMark)
	})
}

// stripPayloads empties each quoted payload whose first byte next finds (the offset in rest; -1 when there is none
// left, -(n+2) to skip n bytes without cutting). The line is copied only once something is cut.
func stripPayloads(line []byte, next func(rest []byte) int) []byte {
	var out []byte
	rest := line
	for {
		start := next(rest)
		if start == -1 {
			break
		}
		if start < -1 {
			skip := -start - 2
			if out != nil {
				out = append(out, rest[:skip]...)
			}
			rest = rest[skip:]
			continue
		}
		k := bytes.IndexByte(rest[start:], '"')
		if k < 0 || bytes.IndexByte(rest[start:start+k], '\\') >= 0 {
			if out != nil {
				out = append(out, rest[:start]...)
			}
			rest = rest[start:]
			continue
		}
		if out == nil {
			out = make([]byte, 0, len(line)-k)
			out = append(out, line[:len(line)-len(rest)]...)
		}
		out = append(out, rest[:start]...)
		rest = rest[start+k:]
	}
	if out == nil {
		return line
	}
	return append(out, rest...)
}
