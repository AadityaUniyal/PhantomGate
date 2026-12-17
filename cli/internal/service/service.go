// Package service looks up PhantomGate verdicts from the hosted database.
//
// Lookups are k-anonymous (DESIGN.md §10, T5): the client sends only the ecosystem and the
// first five hex characters of sha256("<ecosystem>:<normalized name>"). The server returns
// every verdict sharing that prefix and the client picks its own match locally, so the
// service never learns which package was checked.
package service

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/AadityaUniyal/PhantomGate/cli/internal/pkgname"
	"github.com/AadityaUniyal/PhantomGate/cli/internal/verdict"
)

// Defaults point at the public PhantomGate project. The publishable key is designed to be
// shipped in clients: it can only do what row-level security and grants allow the anonymous
// role to do (read public verdicts, call the lookup function).
const (
	DefaultURL = "https://qukqahhbhrpthplpiuzm.supabase.co"
	DefaultKey = "sb_publishable_JkeG48jjvJRPtUFoLmWgAg_ogV7-Rpn"

	// PrefixLen is the number of hash characters sent to the server.
	PrefixLen = 5
)

// ErrUnavailable wraps any failure to get an answer from the service.
var ErrUnavailable = errors.New("phantomgate service unavailable")

// Client calls the lookup_verdicts_by_prefix RPC.
type Client struct {
	BaseURL string
	APIKey  string
	HTTP    *http.Client
}

// New returns a client using PHANTOMGATE_API_URL / PHANTOMGATE_API_KEY when set, else the defaults.
func New() *Client {
	c := &Client{
		BaseURL: DefaultURL,
		APIKey:  DefaultKey,
		// Short timeout: this is the hot path, and the CLI falls back to the registry.
		HTTP: &http.Client{Timeout: 4 * time.Second},
	}
	if v := strings.TrimSpace(os.Getenv("PHANTOMGATE_API_URL")); v != "" {
		c.BaseURL = strings.TrimRight(v, "/")
	}
	if v := strings.TrimSpace(os.Getenv("PHANTOMGATE_API_KEY")); v != "" {
		c.APIKey = v
	}
	return c
}

type lookupRequest struct {
	Ecosystem string `json:"p_ecosystem"`
	Prefix    string `json:"p_prefix"`
}

type lookupRow struct {
	NameSHA256    string          `json:"name_sha256"`
	Level         string          `json:"level"`
	Score         float64         `json:"score"`
	Reasons       json.RawMessage `json:"reasons"`
	EngineVersion string          `json:"engine_version"`
	Signature     *string         `json:"signature"`
	VerdictAt     time.Time       `json:"verdict_at"`
}

// Lookup returns the service's verdict for spec, or found=false when the service has none.
func (c *Client) Lookup(ctx context.Context, spec pkgname.Spec) (result verdict.Result, found bool, err error) {
	hash := spec.Hash()
	body, err := json.Marshal(lookupRequest{Ecosystem: string(spec.Ecosystem), Prefix: hash[:PrefixLen]})
	if err != nil {
		return verdict.Result{}, false, err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.BaseURL+"/rest/v1/rpc/lookup_verdicts_by_prefix", bytes.NewReader(body))
	if err != nil {
		return verdict.Result{}, false, err
	}
	req.Header.Set("apikey", c.APIKey)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "phantomgate-cli/0.1")

	resp, err := c.HTTP.Do(req)
	if err != nil {
		return verdict.Result{}, false, fmt.Errorf("%w: %v", ErrUnavailable, err)
	}
	defer resp.Body.Close()

	data, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return verdict.Result{}, false, fmt.Errorf("%w: reading response: %v", ErrUnavailable, err)
	}
	if resp.StatusCode != http.StatusOK {
		return verdict.Result{}, false, fmt.Errorf("%w: status %d: %s", ErrUnavailable, resp.StatusCode, truncate(string(data), 200))
	}

	var rows []lookupRow
	if err := json.Unmarshal(data, &rows); err != nil {
		return verdict.Result{}, false, fmt.Errorf("%w: decoding response: %v", ErrUnavailable, err)
	}

	for _, row := range rows {
		if row.NameSHA256 != hash {
			continue // another package sharing the prefix
		}
		level, err := verdict.ParseLevel(row.Level)
		if err != nil {
			return verdict.Result{}, false, fmt.Errorf("%w: %v", ErrUnavailable, err)
		}
		// TODO(v1): verify row.Signature (Ed25519) against the embedded public key and
		// reject unsigned or invalid verdicts (DESIGN.md §10, T6).
		return verdict.Result{
			Level:         level,
			Score:         row.Score,
			Reasons:       decodeReasons(row.Reasons),
			EngineVersion: row.EngineVersion,
			EvaluatedAt:   row.VerdictAt.UTC(),
		}, true, nil
	}
	return verdict.Result{}, false, nil
}

// decodeReasons accepts the verdict.Reason shape and ignores malformed entries rather than
// failing the whole lookup.
func decodeReasons(raw json.RawMessage) []verdict.Reason {
	var items []json.RawMessage
	if json.Unmarshal(raw, &items) != nil {
		return nil
	}
	reasons := make([]verdict.Reason, 0, len(items))
	for _, item := range items {
		var r verdict.Reason
		if json.Unmarshal(item, &r) == nil && r.Message != "" {
			reasons = append(reasons, r)
		}
	}
	return reasons
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "…"
}
