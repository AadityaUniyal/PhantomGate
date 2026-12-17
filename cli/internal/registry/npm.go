package registry

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"

	"github.com/AadityaUniyal/PhantomGate/cli/internal/pkgname"
)

// NPM reads the public npm registry and download-count APIs.
type NPM struct {
	RegistryURL  string // default https://registry.npmjs.org
	DownloadsURL string // default https://api.npmjs.org
	get          *httpGetter
}

func NewNPM(c *http.Client) *NPM {
	return &NPM{
		RegistryURL:  "https://registry.npmjs.org",
		DownloadsURL: "https://api.npmjs.org",
		get:          newGetter(c),
	}
}

// npmPackument holds only the fields we need from the full package document.
// Fields not listed here ("versions", "readme", ...) are skipped by the decoder
// instead of being kept in memory.
type npmPackument struct {
	Name        string            `json:"name"`
	Description string            `json:"description"`
	DistTags    map[string]string `json:"dist-tags"`
	Time        map[string]string `json:"time"`
	Maintainers []json.RawMessage `json:"maintainers"`
	Repository  json.RawMessage   `json:"repository"`
}

// npmManifest is a single version's package.json as published.
type npmManifest struct {
	Scripts    map[string]string `json:"scripts"`
	Repository json.RawMessage   `json:"repository"`
}

func (n *NPM) Lookup(ctx context.Context, spec pkgname.Spec) (*Metadata, error) {
	if spec.Ecosystem != pkgname.NPM {
		return nil, fmt.Errorf("npm client cannot look up %s", spec)
	}
	name := spec.Normalized()
	escaped := escapeNPMName(name)

	body, err := n.get.get(ctx, n.RegistryURL+"/"+escaped, "application/json")
	if err != nil {
		return nil, err
	}
	md := &Metadata{Ecosystem: pkgname.NPM, Name: spec.Name}
	if body == nil {
		md.ScopeOwned = n.scopeOwned(ctx, name)
		if v := SeparatorFree(pkgname.NPM, name); v != "" {
			// Best-effort: an unanswered probe leaves the name unrefused.
			if ok, err := n.get.exists(ctx, n.RegistryURL+"/"+escapeNPMName(v)); err == nil && ok {
				md.Refused, md.SimilarTo = RefusedSimilar, v
			}
		}
		return md, nil
	}

	var doc npmPackument
	if err := json.Unmarshal(body, &doc); err != nil {
		return nil, fmt.Errorf("decode npm document for %s: %w", name, err)
	}
	md.Exists = true
	md.Name = doc.Name
	md.Description = strings.TrimSpace(doc.Description)
	md.LatestVersion = doc.DistTags["latest"]
	md.MaintainerCount = intPtr(len(doc.Maintainers))
	md.RepositoryURL = repositoryURL(doc.Repository)

	for k, v := range doc.Time {
		if k == "created" || k == "modified" {
			continue
		}
		md.ReleaseCount++
		if t, ok := parseTime(v); ok && (md.CreatedAt.IsZero() || t.Before(md.CreatedAt)) {
			md.CreatedAt = t
		}
	}
	if t, ok := parseTime(doc.Time["created"]); ok && (md.CreatedAt.IsZero() || t.Before(md.CreatedAt)) {
		md.CreatedAt = t
	}
	if t, ok := parseTime(doc.Time[md.LatestVersion]); ok {
		md.LatestReleaseAt = t
	}

	// Install scripts come from the latest version's manifest (a small document).
	if md.LatestVersion != "" {
		mbody, err := n.get.get(ctx, n.RegistryURL+"/"+escaped+"/"+url.PathEscape(md.LatestVersion), "application/json")
		if err != nil {
			return nil, err
		}
		if mbody != nil {
			var m npmManifest
			if err := json.Unmarshal(mbody, &m); err != nil {
				return nil, fmt.Errorf("decode npm manifest for %s@%s: %w", name, md.LatestVersion, err)
			}
			md.InstallScripts = boolPtr(hasInstallHook(m.Scripts))
			if md.RepositoryURL == "" {
				md.RepositoryURL = repositoryURL(m.Repository)
			}
		}
	}

	// Download counts are best-effort: failure leaves the field nil rather than failing the lookup.
	if dbody, err := n.get.get(ctx, n.DownloadsURL+"/downloads/point/last-week/"+escaped, "application/json"); err == nil && dbody != nil {
		var d struct {
			Downloads int64 `json:"downloads"`
		}
		if json.Unmarshal(dbody, &d) == nil {
			md.WeeklyDownloads = int64Ptr(d.Downloads)
		}
	}
	return md, nil
}

// scopeOwned checks whether anyone holds the scope of a missing scoped name. The org
// endpoint answers for user scopes as well as organisations: 200 (possibly an empty list)
// when the scope is held, 404 "Scope not found" when it is not. HEAD avoids downloading
// the package list, which runs to hundreds of kilobytes for large scopes. The check is
// best-effort: any failure leaves the answer unknown rather than failing the lookup.
func (n *NPM) scopeOwned(ctx context.Context, name string) *bool {
	scope := Scope(name)
	if scope == "" {
		return nil
	}
	owned, err := n.get.exists(ctx, n.RegistryURL+"/-/org/"+url.PathEscape(scope)+"/package")
	if err != nil {
		return nil
	}
	return boolPtr(owned)
}

// Scope returns the scope of an npm name without the "@" ("@acme/widget" -> "acme"),
// or "" for an unscoped name.
func Scope(name string) string {
	if !strings.HasPrefix(name, "@") {
		return ""
	}
	scope, _, ok := strings.Cut(name[1:], "/")
	if !ok {
		return ""
	}
	return scope
}

// escapeNPMName encodes the scope separator: "@scope/name" -> "@scope%2Fname".
func escapeNPMName(name string) string {
	return strings.Replace(url.PathEscape(name), "%40", "@", 1)
}

// hasInstallHook reports lifecycle scripts that run on `npm install`.
func hasInstallHook(scripts map[string]string) bool {
	for _, k := range []string{"preinstall", "install", "postinstall"} {
		if strings.TrimSpace(scripts[k]) != "" {
			return true
		}
	}
	return false
}

// repositoryURL accepts both "repository": "github:user/repo" and {"type": "git", "url": "..."}.
func repositoryURL(raw json.RawMessage) string {
	if len(raw) == 0 {
		return ""
	}
	var s string
	if json.Unmarshal(raw, &s) == nil {
		return s
	}
	var obj struct {
		URL string `json:"url"`
	}
	if json.Unmarshal(raw, &obj) == nil {
		return obj.URL
	}
	return ""
}
