// Package registry fetches package metadata from public registries (PyPI, npm).
//
// Clients only read public metadata; they never download or execute package code.
package registry

import (
	"context"
	"errors"
	"fmt"
	"io"
	"math/rand/v2"
	"net/http"
	"strconv"
	"time"

	"github.com/AadityaUniyal/PhantomGate/cli/internal/pkgname"
)

// Metadata is the registry information used to compute signals.
// Pointer fields are nil when the registry does not provide the value.
type Metadata struct {
	Ecosystem       pkgname.Ecosystem `json:"ecosystem"`
	Name            string            `json:"name"` // canonical name as the registry reports it
	Exists          bool              `json:"exists"`
	LatestVersion   string            `json:"latest_version,omitempty"`
	CreatedAt       time.Time         `json:"created_at,omitzero"`        // first release / registration
	LatestReleaseAt time.Time         `json:"latest_release_at,omitzero"` // latest version's publish time
	ReleaseCount    int               `json:"release_count"`
	MaintainerCount *int              `json:"maintainer_count,omitempty"`
	RepositoryURL   string            `json:"repository_url,omitempty"`
	Description     string            `json:"description,omitempty"`
	// InstallScripts reports whether installing the latest version runs package code:
	// npm preinstall/install/postinstall scripts, or a PyPI release with no wheel
	// (pip then builds the sdist, executing setup.py).
	InstallScripts  *bool  `json:"install_scripts,omitempty"`
	WeeklyDownloads *int64 `json:"weekly_downloads,omitempty"`
	// ScopeOwned is set only for a scoped npm name that does not exist: true when an npm
	// user or organisation already holds the scope (only they can publish under it), false
	// when nobody does, nil when the registry could not tell.
	ScopeOwned *bool `json:"scope_owned,omitempty"`
	// Refused is set only for a name that does not exist and that the registry would not
	// let an outsider register: RefusedStdlib or RefusedSimilar. "" means no checked rule
	// applies (registries also keep private lists, so it is not a guarantee).
	Refused string `json:"refused,omitempty"`
	// SimilarTo is the existing package a RefusedSimilar name collides with.
	SimilarTo string `json:"similar_to,omitempty"`
}

// Client looks up metadata for one package. A package that does not exist is
// reported as Metadata{Exists: false} with a nil error.
type Client interface {
	Lookup(ctx context.Context, spec pkgname.Spec) (*Metadata, error)
}

// ErrUnavailable wraps failures to reach the registry (network, 5xx, rate limit).
var ErrUnavailable = errors.New("registry unavailable")

// userAgent identifies the tool generically; it carries no user information.
const userAgent = "phantomgate-cli/0.1"

// maxBody caps how much of a response is read. Full npm documents for very popular
// packages can be tens of megabytes.
const maxBody = 64 << 20

// httpGetter performs GET requests with retries for transient failures.
type httpGetter struct {
	client   *http.Client
	attempts int
	backoff  time.Duration // base delay; doubled per attempt, with jitter
}

// defaultClient bounds how long a server may take to start responding, but not how long
// the body takes: full npm documents for popular packages are megabytes, and a whole-request
// timeout made slow-but-healthy downloads fail and retry from scratch. Callers bound the
// total time with the request context.
var defaultClient = &http.Client{Transport: func() http.RoundTripper {
	t := http.DefaultTransport.(*http.Transport).Clone()
	t.ResponseHeaderTimeout = 15 * time.Second
	return t
}()}

func newGetter(c *http.Client) *httpGetter {
	if c == nil {
		c = defaultClient
	}
	return &httpGetter{client: c, attempts: 3, backoff: 300 * time.Millisecond}
}

// get returns the body for 200, (nil, nil) for 404, and an ErrUnavailable-wrapped
// error once retries for 429/5xx/network errors are exhausted.
func (g *httpGetter) get(ctx context.Context, url, accept string) ([]byte, error) {
	return g.do(ctx, http.MethodGet, url, accept)
}

// exists sends HEAD and reports 200 as true and 404 as false, with the same retries as get.
func (g *httpGetter) exists(ctx context.Context, url string) (bool, error) {
	body, err := g.do(ctx, http.MethodHead, url, "")
	if err != nil {
		return false, err
	}
	return body != nil, nil
}

func (g *httpGetter) do(ctx context.Context, method, url, accept string) ([]byte, error) {
	var lastErr error
	for attempt := 0; attempt < g.attempts; attempt++ {
		if attempt > 0 {
			if err := sleep(ctx, g.delay(attempt, lastErr)); err != nil {
				return nil, err
			}
		}

		req, err := http.NewRequestWithContext(ctx, method, url, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("User-Agent", userAgent)
		if accept != "" {
			req.Header.Set("Accept", accept)
		}

		resp, err := g.client.Do(req)
		if err != nil {
			if ctx.Err() != nil {
				return nil, ctx.Err()
			}
			lastErr = err
			continue
		}

		body, readErr := io.ReadAll(io.LimitReader(resp.Body, maxBody+1))
		resp.Body.Close()

		switch {
		case resp.StatusCode == http.StatusOK:
			if readErr != nil {
				lastErr = readErr
				continue
			}
			if len(body) > maxBody {
				return nil, fmt.Errorf("%w: response from %s exceeds %d bytes", ErrUnavailable, url, maxBody)
			}
			if body == nil {
				body = []byte{} // non-nil marks "found", also for HEAD and empty bodies
			}
			return body, nil
		case resp.StatusCode == http.StatusNotFound:
			return nil, nil
		case resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= 500:
			lastErr = &statusError{code: resp.StatusCode, retryAfter: parseRetryAfter(resp.Header.Get("Retry-After"))}
			continue
		default:
			return nil, fmt.Errorf("unexpected status %d from %s", resp.StatusCode, url)
		}
	}
	return nil, fmt.Errorf("%w: %s: %v", ErrUnavailable, url, lastErr)
}

func (g *httpGetter) delay(attempt int, lastErr error) time.Duration {
	var se *statusError
	if errors.As(lastErr, &se) && se.retryAfter > 0 {
		return min(se.retryAfter, 10*time.Second)
	}
	d := g.backoff << (attempt - 1)
	return d/2 + time.Duration(rand.Int64N(int64(d/2)+1)) // equal jitter
}

type statusError struct {
	code       int
	retryAfter time.Duration
}

func (e *statusError) Error() string { return "status " + strconv.Itoa(e.code) }

func parseRetryAfter(v string) time.Duration {
	if secs, err := strconv.Atoi(v); err == nil && secs > 0 {
		return time.Duration(secs) * time.Second
	}
	return 0
}

func sleep(ctx context.Context, d time.Duration) error {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-t.C:
		return nil
	}
}

// ForEcosystem returns the default client for an ecosystem.
func ForEcosystem(eco pkgname.Ecosystem, c *http.Client) (Client, error) {
	switch eco {
	case pkgname.PyPI:
		return NewPyPI(c), nil
	case pkgname.NPM:
		return NewNPM(c), nil
	}
	return nil, fmt.Errorf("no registry client for ecosystem %q", eco)
}

func boolPtr(b bool) *bool    { return &b }
func intPtr(i int) *int       { return &i }
func int64Ptr(i int64) *int64 { return &i }
