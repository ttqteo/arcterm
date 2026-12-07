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

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// what a message left queued or answering by a wavesrv that died reads as when the store opens
const restartedError = "Arc restarted while it answered"

// Store keeps the threads, one per agent block, in memory and in one JSON file written whole through a temp file and a
// rename. A thread is a value the store replaces and never changes in place, so one returned by Get, Append or Update
// may be read while the store goes on; its slices must not be written to. Safe for concurrent use.
type Store struct {
	mu      sync.Mutex
	path    string
	threads map[string]wshrpc.SideChatThread
}

// OpenStore reads the file at path: a missing file is an empty store. A message left queued or answering, whose call
// died with the last wavesrv, comes back failed (with no answer: the partial one is not kept). The store is never nil:
// on a file that cannot be read the error is for the caller to log and the store starts empty, since a broken file must
// not stop wavesrv.
func OpenStore(path string) (*Store, error) {
	s := &Store{path: path, threads: map[string]wshrpc.SideChatThread{}}
	raw, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return s, nil
	}
	if err != nil {
		return s, fmt.Errorf("sidechat: reading %s: %w", path, err)
	}
	var threads []wshrpc.SideChatThread
	if err := json.Unmarshal(raw, &threads); err != nil {
		return s, fmt.Errorf("sidechat: %s is not readable, the store starts empty: %w", path, err)
	}
	for _, t := range threads {
		if t.BlockId == "" {
			continue
		}
		for i := range t.Messages {
			if m := &t.Messages[i]; m.State == wshrpc.SideChatState_Queued || m.State == wshrpc.SideChatState_Answering {
				m.State, m.Error, m.Answer = wshrpc.SideChatState_Failed, restartedError, ""
			}
		}
		s.threads[t.BlockId] = normalize(t)
	}
	return s, nil
}

// normalize gives a thread's messages as [], never null: the frontend reads the list.
func normalize(t wshrpc.SideChatThread) wshrpc.SideChatThread {
	if t.Messages == nil {
		t.Messages = []wshrpc.SideChatMessage{}
	}
	return t
}

// Get is the thread kept for blockID.
func (s *Store) Get(blockID string) (wshrpc.SideChatThread, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	t, ok := s.threads[blockID]
	return t, ok
}

// Append puts msg at the end of blockID's thread, making the thread when there is none, and answers the thread as it
// now is. The thread's Ts is the latest of its Ts and msg's. A store past MaxThreads drops the threads with the oldest
// Ts, never the one just appended to. A message with no id, or no block id, is refused with an empty thread. Like
// chatjudge's store, a failed write is logged and returned along with the thread: the change holds in memory.
func (s *Store) Append(blockID string, msg wshrpc.SideChatMessage) (wshrpc.SideChatThread, error) {
	if blockID == "" {
		return wshrpc.SideChatThread{}, errors.New("sidechat: a thread needs a block id")
	}
	if msg.Id == "" {
		return wshrpc.SideChatThread{}, errors.New("sidechat: a message needs an id")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	t := s.threads[blockID]
	t.BlockId = blockID
	t.Messages = append(slices.Clone(t.Messages), msg)
	t.Ts = max(t.Ts, msg.Ts)
	s.threads[blockID] = t
	if len(s.threads) > MaxThreads {
		for _, old := range s.sorted() {
			if len(s.threads) <= MaxThreads {
				break
			}
			if old.BlockId != blockID {
				delete(s.threads, old.BlockId)
			}
		}
	}
	return t, s.save()
}

// Update runs fn on the message msgID of blockID's thread, in place of a copy the store then keeps, and answers the
// thread as it now is. The thread's Ts becomes the later of its Ts and the message's EndTs. fn runs under the store's
// lock, so it must not call the store. A thread or message that is not there is an error with an empty thread; a failed
// write is logged and returned along with the thread, as Append's is.
func (s *Store) Update(blockID, msgID string, fn func(*wshrpc.SideChatMessage)) (wshrpc.SideChatThread, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	t, ok := s.threads[blockID]
	if !ok {
		return wshrpc.SideChatThread{}, fmt.Errorf("sidechat: no thread for block %q", blockID)
	}
	i := slices.IndexFunc(t.Messages, func(m wshrpc.SideChatMessage) bool { return m.Id == msgID })
	if i < 0 {
		return wshrpc.SideChatThread{}, fmt.Errorf("sidechat: no message %q in the thread of block %q", msgID, blockID)
	}
	t.Messages = slices.Clone(t.Messages)
	fn(&t.Messages[i])
	t.Ts = max(t.Ts, t.Messages[i].EndTs)
	s.threads[blockID] = t
	return t, s.save()
}

// Prune drops every thread whose block alive says is gone, and writes the file when any went. alive is called with the
// store unlocked, once per thread, so it may read the store or a database.
func (s *Store) Prune(alive func(blockID string) bool) error {
	s.mu.Lock()
	ids := make([]string, 0, len(s.threads))
	for id := range s.threads {
		ids = append(ids, id)
	}
	s.mu.Unlock()

	var gone []string
	for _, id := range ids {
		if !alive(id) {
			gone = append(gone, id)
		}
	}
	if len(gone) == 0 {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, id := range gone {
		delete(s.threads, id)
	}
	return s.save()
}

// sorted is every thread, oldest Ts first, a tie by block id. The caller holds mu.
func (s *Store) sorted() []wshrpc.SideChatThread {
	out := make([]wshrpc.SideChatThread, 0, len(s.threads))
	for _, t := range s.threads {
		out = append(out, t)
	}
	slices.SortFunc(out, func(a, b wshrpc.SideChatThread) int {
		if a.Ts != b.Ts {
			if a.Ts < b.Ts {
				return -1
			}
			return 1
		}
		return strings.Compare(a.BlockId, b.BlockId)
	})
	return out
}

// save writes every thread to the file through a temp file and a rename. The caller holds mu. A failure is logged here,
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
