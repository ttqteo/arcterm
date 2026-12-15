// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package sidechat

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"

	"github.com/google/uuid"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// what a message left queued or answering by a wavesrv that died reads as when the store opens
const restartedError = "Arc restarted while it answered"

// Store keeps the chats, several per agent block and each under an id of its own, in memory and in one JSON file written
// whole through a temp file and a rename. A chat is a value the store replaces and never changes in place, so one
// returned by Start, Append, Chat, List or Update may be read while the store goes on; its slices must not be written
// to. Safe for concurrent use.
type Store struct {
	mu    sync.Mutex
	path  string
	chats map[string]wshrpc.SideChatThread // by chat id
}

// OpenStore reads the file at path: a missing file is an empty store. A message left queued or answering, whose call
// died with the last wavesrv, comes back failed (with no answer: the partial one is not kept). A thread an earlier
// wavesrv wrote, one per block and with no id, opens as one chat whose id is its block id. The store is never nil: on a
// file that cannot be read the error is for the caller to log and the store starts empty, since a broken file must not
// stop wavesrv.
func OpenStore(path string) (*Store, error) {
	s := &Store{path: path, chats: map[string]wshrpc.SideChatThread{}}
	raw, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return s, nil
	}
	if err != nil {
		return s, fmt.Errorf("sidechat: reading %s: %w", path, err)
	}
	var chats []wshrpc.SideChatThread
	if err := json.Unmarshal(raw, &chats); err != nil {
		return s, fmt.Errorf("sidechat: %s is not readable, the store starts empty: %w", path, err)
	}
	for _, c := range chats {
		if c.BlockId == "" {
			continue
		}
		if c.Id == "" {
			c.Id = c.BlockId // a thread kept from before a block held several chats
		}
		for i := range c.Messages {
			if m := &c.Messages[i]; m.State == wshrpc.SideChatState_Queued || m.State == wshrpc.SideChatState_Answering {
				m.State, m.Error, m.Answer = wshrpc.SideChatState_Failed, restartedError, ""
			}
		}
		s.chats[c.Id] = normalize(c)
	}
	return s, nil
}

// normalize gives a chat's messages as [], never null: the frontend reads the list.
func normalize(c wshrpc.SideChatThread) wshrpc.SideChatThread {
	if c.Messages == nil {
		c.Messages = []wshrpc.SideChatMessage{}
	}
	return c
}

// Chat is the chat kept under chatID.
func (s *Store) Chat(chatID string) (wshrpc.SideChatThread, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	c, ok := s.chats[chatID]
	return c, ok
}

// startedAt is when a chat was begun: its first question's Ts (the chat's own Ts moves with each answer).
func startedAt(c wshrpc.SideChatThread) int64 {
	if len(c.Messages) > 0 {
		return c.Messages[0].Ts
	}
	return c.Ts
}

// List is blockID's chats, newest first by when each started, a tie by id (so a chip does not move when its chat is
// answered). Never nil.
func (s *Store) List(blockID string) []wshrpc.SideChatThread {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := []wshrpc.SideChatThread{}
	for _, c := range s.chats {
		if c.BlockId == blockID {
			out = append(out, c)
		}
	}
	slices.SortFunc(out, func(a, b wshrpc.SideChatThread) int {
		if sa, sb := startedAt(a), startedAt(b); sa != sb {
			if sa > sb {
				return -1
			}
			return 1
		}
		return strings.Compare(a.Id, b.Id)
	})
	return out
}

// Start makes a chat for blockID with msg as its first question, under a fresh id, and answers it. btw says a /btw
// typed in Chat started it and anchor, for one that did, is the uuid of the last Chat entry that had one at the time. The
// chat's Ts is msg's. A store past MaxThreads drops the chats with the oldest Ts, never the one just started. A message
// with no id, or no block id, is refused with an empty chat. Like chatjudge's store, a failed write is logged and returned
// along with the chat: the change holds in memory.
func (s *Store) Start(blockID string, btw bool, anchor string, msg wshrpc.SideChatMessage) (wshrpc.SideChatThread, error) {
	if blockID == "" {
		return wshrpc.SideChatThread{}, errors.New("sidechat: a chat needs a block id")
	}
	if msg.Id == "" {
		return wshrpc.SideChatThread{}, errors.New("sidechat: a message needs an id")
	}
	c := wshrpc.SideChatThread{
		Id:       uuid.NewString(),
		BlockId:  blockID,
		Btw:      btw,
		Anchor:   anchor,
		Messages: []wshrpc.SideChatMessage{msg},
		Ts:       msg.Ts,
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.chats[c.Id] = c
	if len(s.chats) > MaxThreads {
		for _, old := range s.sorted() {
			if len(s.chats) <= MaxThreads {
				break
			}
			if old.Id != c.Id {
				delete(s.chats, old.Id)
			}
		}
	}
	return c, s.save()
}

// Append puts msg at the end of chat chatID, which must be blockID's, and answers the chat as it now is. The chat's Ts
// is the latest of its Ts and msg's. A chat that is not there, or is another block's, and a message with no id are
// refused with an empty chat. A failed write is logged and returned along with the chat, as Start's is.
func (s *Store) Append(blockID, chatID string, msg wshrpc.SideChatMessage) (wshrpc.SideChatThread, error) {
	if blockID == "" {
		return wshrpc.SideChatThread{}, errors.New("sidechat: a chat needs a block id")
	}
	if msg.Id == "" {
		return wshrpc.SideChatThread{}, errors.New("sidechat: a message needs an id")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	c, ok := s.chats[chatID]
	if !ok {
		return wshrpc.SideChatThread{}, fmt.Errorf("sidechat: no chat %q", chatID)
	}
	if c.BlockId != blockID {
		return wshrpc.SideChatThread{}, fmt.Errorf("sidechat: chat %q is not block %q's", chatID, blockID)
	}
	c.Messages = append(slices.Clone(c.Messages), msg)
	c.Ts = max(c.Ts, msg.Ts)
	s.chats[chatID] = c
	return c, s.save()
}

// Update runs fn on the message msgID of chat chatID, in place of a copy the store then keeps, and answers the chat as it
// now is. The chat's Ts becomes the later of its Ts and the message's EndTs. fn runs under the store's lock, so it must
// not call the store. A chat or message that is not there is an error with an empty chat; a failed write is logged and
// returned along with the chat, as Start's is.
func (s *Store) Update(chatID, msgID string, fn func(*wshrpc.SideChatMessage)) (wshrpc.SideChatThread, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	c, ok := s.chats[chatID]
	if !ok {
		return wshrpc.SideChatThread{}, fmt.Errorf("sidechat: no chat %q", chatID)
	}
	i := slices.IndexFunc(c.Messages, func(m wshrpc.SideChatMessage) bool { return m.Id == msgID })
	if i < 0 {
		return wshrpc.SideChatThread{}, fmt.Errorf("sidechat: no message %q in chat %q", msgID, chatID)
	}
	c.Messages = slices.Clone(c.Messages)
	fn(&c.Messages[i])
	c.Ts = max(c.Ts, c.Messages[i].EndTs)
	s.chats[chatID] = c
	return c, s.save()
}

// Prune drops every chat whose block alive says is gone, and writes the file when any went. alive is called with the
// store unlocked, once per block, so it may read the store or a database.
func (s *Store) Prune(alive func(blockID string) bool) error {
	s.mu.Lock()
	seen := map[string]bool{}
	blocks := make([]string, 0, len(s.chats))
	for _, c := range s.chats {
		if !seen[c.BlockId] {
			seen[c.BlockId] = true
			blocks = append(blocks, c.BlockId)
		}
	}
	s.mu.Unlock()

	gone := map[string]bool{}
	for _, id := range blocks {
		if !alive(id) {
			gone[id] = true
		}
	}
	if len(gone) == 0 {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for id, c := range s.chats {
		if gone[c.BlockId] {
			delete(s.chats, id)
		}
	}
	return s.save()
}

// sorted is every chat, oldest Ts (last activity) first, a tie by id. The caller holds mu.
func (s *Store) sorted() []wshrpc.SideChatThread {
	out := make([]wshrpc.SideChatThread, 0, len(s.chats))
	for _, c := range s.chats {
		out = append(out, c)
	}
	slices.SortFunc(out, func(a, b wshrpc.SideChatThread) int {
		if a.Ts != b.Ts {
			if a.Ts < b.Ts {
				return -1
			}
			return 1
		}
		return strings.Compare(a.Id, b.Id)
	})
	return out
}

// save writes every chat to the file through a temp file and a rename. The caller holds mu. A failure is logged here,
// where waveapp.log is, and returned.
func (s *Store) save() error {
	if err := s.write(); err != nil {
		log.Printf("sidechat: writing %s failed: %v\n", s.path, err)
		return fmt.Errorf("sidechat: writing %s: %w", s.path, err)
	}
	return nil
}

func (s *Store) write() error {
	raw, err := json.Marshal(s.sorted())
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return err
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o600); err != nil {
		return err
	}
	if err := os.Rename(tmp, s.path); err != nil {
		os.Remove(tmp)
		return err
	}
	return nil
}
