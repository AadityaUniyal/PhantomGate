package registry

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/AadityaUniyal/PhantomGate/cli/internal/pkgname"
)

// PyPI reads the PyPI JSON API: https://docs.pypi.org/api/json/
type PyPI struct {
	BaseURL string // default https://pypi.org
	get     *httpGetter
}

func NewPyPI(c *http.Client) *PyPI {
	return &PyPI{BaseURL: "https://pypi.org", get: newGetter(c)}
}

type pypiFile struct {
	PackageType string `json:"packagetype"` // "sdist" or "bdist_wheel"
	UploadTime  string `json:"upload_time_iso_8601"`
	Yanked      bool   `json:"yanked"`
}

type pypiResponse struct {
	Info struct {
		Name        string            `json:"name"`
		Version     string            `json:"version"`
		Summary     string            `json:"summary"`
		HomePage    string            `json:"home_page"`
		ProjectURLs map[string]string `json:"project_urls"`
	} `json:"info"`
	Releases map[string][]pypiFile `json:"releases"`
	URLs     []pypiFile            `json:"urls"` // files of the latest version
}

func (p *PyPI) Lookup(ctx context.Context, spec pkgname.Spec) (*Metadata, error) {
	if spec.Ecosystem != pkgname.PyPI {
		return nil, fmt.Errorf("pypi client cannot look up %s", spec)
	}
	endpoint := fmt.Sprintf("%s/pypi/%s/json", p.BaseURL, url.PathEscape(spec.Normalized()))
	body, err := p.get.get(ctx, endpoint, "application/json")
	if err != nil {
		return nil, err
	}
	md := &Metadata{Ecosystem: pkgname.PyPI, Name: spec.Name}
	if body == nil { // 404: does not exist
		switch v := SeparatorFree(pkgname.PyPI, spec.Name); {
		case IsPyPIStdlib(spec.Name):
			md.Refused = RefusedStdlib
		case v != "":
			// Best-effort: an unanswered probe leaves the name unrefused.
			if ok, err := p.get.exists(ctx, fmt.Sprintf("%s/pypi/%s/json", p.BaseURL, url.PathEscape(v))); err == nil && ok {
				md.Refused, md.SimilarTo = RefusedSimilar, v
			}
		}
		return md, nil
	}

	var r pypiResponse
	if err := json.Unmarshal(body, &r); err != nil {
		return nil, fmt.Errorf("decode PyPI response for %s: %w", spec.Name, err)
	}

	md.Exists = true
	md.Name = r.Info.Name
	md.LatestVersion = r.Info.Version
	md.Description = strings.TrimSpace(r.Info.Summary)
	md.RepositoryURL = pickRepositoryURL(r.Info.ProjectURLs, r.Info.HomePage)

	// A release counts if it has at least one file that is not yanked.
	for _, files := range r.Releases {
		live := false
		for _, f := range files {
			if f.Yanked {
				continue
			}
			live = true
			if t, ok := parseTime(f.UploadTime); ok && (md.CreatedAt.IsZero() || t.Before(md.CreatedAt)) {
				md.CreatedAt = t
			}
		}
		if live {
			md.ReleaseCount++
		}
	}

	if len(r.URLs) > 0 {
		hasWheel := false
		for _, f := range r.URLs {
			if f.PackageType == "bdist_wheel" {
				hasWheel = true
			}
			if t, ok := parseTime(f.UploadTime); ok && t.After(md.LatestReleaseAt) {
				md.LatestReleaseAt = t
			}
		}
		md.InstallScripts = boolPtr(!hasWheel)
	}
	return md, nil
}

// pickRepositoryURL prefers an explicit source/repository link over the homepage.
func pickRepositoryURL(projectURLs map[string]string, homepage string) string {
	for label, u := range projectURLs {
		switch strings.ToLower(label) {
		case "source", "source code", "repository", "code", "github":
			return u
		}
	}
	for _, u := range projectURLs {
		if isCodeHost(u) {
			return u
		}
	}
	if isCodeHost(homepage) {
		return homepage
	}
	return ""
}

func isCodeHost(u string) bool {
	u = strings.ToLower(u)
	return strings.Contains(u, "github.com/") || strings.Contains(u, "gitlab.com/") ||
		strings.Contains(u, "bitbucket.org/") || strings.Contains(u, "codeberg.org/")
}

func parseTime(s string) (time.Time, bool) {
	if s == "" {
		return time.Time{}, false
	}
	t, err := time.Parse(time.RFC3339Nano, s)
	return t, err == nil
}
