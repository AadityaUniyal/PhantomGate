package cache

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/AadityaUniyal/PhantomGate/cli/internal/verdict"
)

func newStore(t *testing.T, clock *time.Time) *Store {
	t.Helper()
	s := Open(filepath.Join(t.TempDir(), "sub", "verdicts.json"))
	s.now = func() time.Time { return *clock }
	return s
}

func TestPutGetExpiry(t *testing.T) {
	clock := time.Date(2026, 12, 17, 0, 0, 0, 0, time.UTC)
	s := newStore(t, &clock)

	if err := s.Put("k1", "pypi:x", verdict.Result{Level: verdict.LevelSafe, Score: 3}); err != nil {
		t.Fatal(err)
	}
	if err := s.Put("k2", "pypi:y", verdict.Result{Level: verdict.LevelPhantom, Score: 100}); err != nil {
		t.Fatal(err)
	}

	clock = clock.Add(2 * time.Hour)
	if _, ok, _ := s.Get("k1"); !ok {
		t.Error("safe verdict should still be fresh after 2h")
	}
	if _, ok, _ := s.Get("k2"); ok {
		t.Error("phantom verdict should expire after 1h")
	}
}

func TestUnknownIsNotCached(t *testing.T) {
	clock := time.Now()
	s := newStore(t, &clock)
	if err := s.Put("k", "npm:z", verdict.Result{Level: verdict.LevelUnknown}); err != nil {
		t.Fatal(err)
	}
	if _, ok, _ := s.Get("k"); ok {
		t.Error("unknown verdicts must not be cached")
	}
}

func TestPersistsAcrossOpen(t *testing.T) {
	clock := time.Now()
	s := newStore(t, &clock)
	if err := s.Put("k", "npm:z", verdict.Result{Level: verdict.LevelCaution, Score: 40}); err != nil {
		t.Fatal(err)
	}
	s2 := Open(s.Path())
	e, ok, err := s2.Get("k")
	if err != nil || !ok || e.Result.Score != 40 || e.Ref != "npm:z" {
		t.Fatalf("reopened Get = %+v, %v, %v", e, ok, err)
	}
}

func TestCorruptFileIsIgnored(t *testing.T) {
	clock := time.Now()
	s := newStore(t, &clock)
	if err := os.MkdirAll(filepath.Dir(s.Path()), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(s.Path(), []byte("{not json"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, ok, err := s.Get("k"); err != nil || ok {
		t.Fatalf("corrupt cache should behave as empty, got ok=%v err=%v", ok, err)
	}
	if err := s.Put("k", "pypi:a", verdict.Result{Level: verdict.LevelSafe}); err != nil {
		t.Fatalf("Put after corrupt file: %v", err)
	}
}

func TestClear(t *testing.T) {
	clock := time.Now()
	s := newStore(t, &clock)
	_ = s.Put("k", "pypi:a", verdict.Result{Level: verdict.LevelSafe})
	if err := s.Clear(); err != nil {
		t.Fatal(err)
	}
	if total, _, _ := s.Stats(); total != 0 {
		t.Errorf("total after Clear = %d", total)
	}
	if err := s.Clear(); err != nil {
		t.Errorf("Clear on missing file: %v", err)
	}
}

func TestBatchDefersWritesUntilFlush(t *testing.T) {
	clock := time.Now()
	s := newStore(t, &clock)
	s.Batch()
	for _, k := range []string{"a", "b", "c"} {
		if err := s.Put(k, "pypi:"+k, verdict.Result{Level: verdict.LevelSafe}); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := os.Stat(s.Path()); !os.IsNotExist(err) {
		t.Fatalf("cache file written before Flush (stat err = %v)", err)
	}
	if _, ok, _ := s.Get("b"); !ok {
		t.Error("batched entry not readable in memory")
	}
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	if total, _, err := Open(s.Path()).Stats(); err != nil || total != 3 {
		t.Errorf("after Flush: %d entries on disk, err %v; want 3", total, err)
	}
}

func TestOlderLocalEngineIsStale(t *testing.T) {
	clock := time.Date(2026, 12, 18, 0, 0, 0, 0, time.UTC)
	s := newStore(t, &clock)
	for k, engine := range map[string]string{"old": "metadata-2026.12.01", "cur": verdict.EngineVersion, "svc": "static-2026.12.27"} {
		if err := s.Put(k, "npm:"+k, verdict.Result{Level: verdict.LevelSafe, EngineVersion: engine}); err != nil {
			t.Fatal(err)
		}
	}
	for k, want := range map[string]bool{"old": false, "cur": true, "svc": true} {
		if _, ok, _ := s.Get(k); ok != want {
			t.Errorf("Get(%s) hit = %v, want %v", k, ok, want)
		}
	}
}
