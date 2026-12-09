// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What names one message in English study mode: the twin of study.Key in pkg/study/key.go (which is
// chatsuggest.ReplyKey, the key Chat's suggested replies use). Both read the last 400 runes of the message with its
// spacing folded, take the sha-256 and keep the first 12 bytes as hex, so the key the mod and wavesrv make from a
// message is the one Chat asks the note of it by. studykey.test.ts and pkg/study/key_test.go pin the same vectors.

const KEY_RUNES = 400;
const KEY_BYTES = 12;

// what Go's strings.Fields splits on (unicode.IsSpace): the ASCII spaces, NEL, the no-break space and the Z category.
// JS's \s differs from it on U+0085 (Go splits there, JS does not) and U+FEFF (the reverse), so the set is spelled out
// by code point rather than borrowed from a regex class.
function isGoSpace(cp: number): boolean {
    return (
        (cp >= 0x09 && cp <= 0x0d) ||
        cp === 0x20 ||
        cp === 0x85 ||
        cp === 0xa0 ||
        cp === 0x1680 ||
        (cp >= 0x2000 && cp <= 0x200a) ||
        cp === 0x2028 ||
        cp === 0x2029 ||
        cp === 0x202f ||
        cp === 0x205f ||
        cp === 0x3000
    );
}

// the message's words joined by one space, as strings.Join(strings.Fields(text), " ") does, as a list of runes: for..of
// walks code points, as Go's []rune does, where string.length counts UTF-16 units
function foldedRunes(text: string): string[] {
    const out: string[] = [];
    let spaced = false;
    for (const ch of text) {
        if (isGoSpace(ch.codePointAt(0)!)) {
            spaced = out.length > 0;
            continue;
        }
        if (spaced) {
            out.push(" ");
            spaced = false;
        }
        out.push(ch);
    }
    return out;
}

/** The key of a message: 24 hex characters, equal to `study.Key(text)` in wavesrv. */
export async function studyKey(text: string): Promise<string> {
    const runes = foldedRunes(text);
    const tail = runes.length > KEY_RUNES ? runes.slice(runes.length - KEY_RUNES) : runes;
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(tail.join("")));
    return Array.from(new Uint8Array(digest).subarray(0, KEY_BYTES), (b) => b.toString(16).padStart(2, "0")).join("");
}
