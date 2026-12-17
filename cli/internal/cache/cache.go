// Package cache stores recent verdicts on disk so repeated checks are instant
// and work offline for a while.
//
// Entries are keyed by the package hash (pkgname.Spec.Hash) and expire by level
// (DESIGN.md §11): risky verdicts expire sooner so new evidence propagates quickly.
package cache

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/AadityaUniyal/PhantomGate/cli/internal/verdict"
)

// TTL returns how long a verdict of the given level stays fresh.
func TTL(l verdict.Level) time.Duration {
	switch l {
	case verdict.LevelSafe:
		return 24 * time.Hour
	case verdict.LevelCaution:
		return 6 * time.Hour
	case verdict.LevelUnknown:
		return 0 // never cache "we couldn't tell"
	default: // block, phantom
		return time.Hour
	}
}

// Entry is one cached verdict.
type Entry struct {
	Ref       string         `json:"ref"`
	Result    verdict.Result `json:"result"`
	ExpiresAt time.Time      `json:"expires_at"`
}

const fileVersion = 1

type file struct {
	Version int              `json:"version"`
	Entries map[string]Entry `json:"entries"`
}

// Store is a JSON-file cache. It is safe for concurrent use within one process;
// writes are atomic (temp file + rename) so a crash never leaves a torn file.
type Store struct {
	path string
	now  func() time.Time

	mu      sync.Mutex
	entries map[string]Entry
	loaded  bool
	batch   bool // defer writes until Flush
	dirty   bool
}

// Open returns a store at path. The file is created lazily on first write.
func Open(path string) *Store {
	return &Store{path: path, now: time.Now}
}

// DefaultPath is <user cache dir>/phantomgate/verdicts.json.
func DefaultPath() (string, error) {
	dir, err := os.UserCacheDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, "phantomgate", "verdicts.json"), nil
}

func (s *Store) load() error {
	if s.loaded {
		return nil
	}
	s.entries = map[string]Entry{}
	data, err := os.ReadFile(s.path)
	if errors.Is(err, fs.ErrNotExist) {
		s.loaded = true
		return nil
	}
	if err != nil {
		return err
	}
	var f file
	if err := json.Unmarshal(data, &f); err != nil || f.Version != fileVersion {
		// Corrupt or old format: start fresh rather than failing the user's check.
		s.loaded = true
		return nil
	}
	if f.Entries != nil {
		s.entries = f.Entries
	}
	s.loaded = true
	return nil
}

// Get returns a fresh entry for key.
func (s *Store) Get(key string) (Entry, bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.load(); err != nil {
		return Entry{}, false, err
	}
	e, ok := s.entries[key]
	if !ok || !s.now().Before(e.ExpiresAt) || staleEngine(e.Result.EngineVersion) {
		return Entry{}, false, nil
	}
	return e, true, nil
}

// staleEngine reports a verdict from an older version of the local metadata engine, whose
// rules may since have changed. Service verdicts (other engines) are kept until they expire.
func staleEngine(v string) bool {
	return strings.HasPrefix(v, "metadata-") && v != verdict.EngineVersion
}

// Put stores a verdict with its level's TTL. Unknown verdicts are not stored.
func (s *Store) Put(key, ref string, r verdict.Result) error {
	ttl := TTL(r.Level)
	if ttl <= 0 {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.load(); err != nil {
		return err
	}
	s.entries[key] = Entry{Ref: ref, Result: r, ExpiresAt: s.now().Add(ttl)}
	s.prune()
	if s.batch {
		s.dirty = true
		return nil
	}
	return s.save()
}

// Batch defers file writes until Flush, so checking hundreds of packages writes the
// cache once instead of once per package.
func (s *Store) Batch() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.batch = true
}

// Flush writes pending changes and ends batch mode.
func (s *Store) Flush() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.batch = false
	if !s.dirty {
		return nil
	}
	s.dirty = false
	return s.save()
}

// Stats reports total and fresh entry counts.
func (s *Store) Stats() (total, fresh int, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.load(); err != nil {
		return 0, 0, err
	}
	now := s.now()
	for _, e := range s.entries {
		total++
		if now.Before(e.ExpiresAt) {
			fresh++
		}
	}
	return total, fresh, nil
}

// Clear removes the cache file.
func (s *Store) Clear() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.entries, s.loaded = map[string]Entry{}, true
	if err := os.Remove(s.path); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	return nil
}

// Path returns the cache file location.
func (s *Store) Path() string { return s.path }

// prune drops entries expired for over a day, bounding file growth.
func (s *Store) prune() {
	cutoff := s.now().Add(-24 * time.Hour)
	for k, e := range s.entries {
		if e.ExpiresAt.Before(cutoff) {
			delete(s.entries, k)
		}
	}
}

func (s *Store) save() error {
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return err
	}
	data, err := json.Marshal(file{Version: fileVersion, Entries: s.entries})
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(s.path), ".verdicts-*.tmp")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		os.Remove(tmpName)
		return err
	}
	if err := tmp.Close(); err != nil {
		os.Remove(tmpName)
		return err
	}
	if err := os.Rename(tmpName, s.path); err != nil {
		os.Remove(tmpName)
		return fmt.Errorf("write cache: %w", err)
	}
	return nil
}
