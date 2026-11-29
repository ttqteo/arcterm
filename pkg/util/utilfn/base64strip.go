// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package utilfn

import "bytes"

var (
	base64SourceMark = []byte(`"type":"base64",`)
	base64DataMark   = []byte(`"data":"`)
)

// base64MarkReach is how far past `"type":"base64",` the `"data":"` key may start (a "media_type" can come between).
const base64MarkReach = 96

// StripBase64Data empties the payload of every base64 source block in a JSON line ({"type":"base64",…,"data":"…"}, how
// a transcript holds a pasted or screenshot image, or a PDF), keeping the block, so the line still says an image was
// there. Image data was a fifth of a Claude transcript corpus and over half of its largest file, and nothing that scans
// them for sessions or usage reads it. A line with no such block is returned as it is, not copied; a payload with an
// escape in it is left whole, since cutting it could break the JSON.
func StripBase64Data(line []byte) []byte {
	var out []byte
	rest := line
	for {
		i := bytes.Index(rest, base64SourceMark)
		if i < 0 {
			break
		}
		after := i + len(base64SourceMark)
		j := bytes.Index(rest[after:min(len(rest), after+base64MarkReach)], base64DataMark)
		if j < 0 {
			if out != nil {
				out = append(out, rest[:after]...)
			}
			rest = rest[after:]
			continue
		}
		dataStart := after + j + len(base64DataMark)
		k := bytes.IndexByte(rest[dataStart:], '"')
		if k < 0 || bytes.IndexByte(rest[dataStart:dataStart+k], '\\') >= 0 {
			if out != nil {
				out = append(out, rest[:dataStart]...)
			}
			rest = rest[dataStart:]
			continue
		}
		if out == nil {
			out = make([]byte, 0, len(line)-k)
			out = append(out, line[:len(line)-len(rest)]...)
		}
		out = append(out, rest[:dataStart]...)
		rest = rest[dataStart+k:]
	}
	if out == nil {
		return line
	}
	return append(out, rest...)
}
