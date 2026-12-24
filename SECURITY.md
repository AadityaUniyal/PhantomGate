# Security policy

PhantomGate is a security tool, so a flaw in it can leave its users exposed. Please report
problems privately so they can be fixed before they are public.

## Reporting a vulnerability

Use GitHub's private reporting: open the repository's **Security** tab and choose
**Report a vulnerability**. Please do not open a public issue or pull request for a
vulnerability.

A useful report says which component is affected (CLI, GitHub Action, web app, `/api/check`,
analyzer, watcher, harvester or database policies), how to reproduce the problem, and what an
attacker could do with it.

You can expect an acknowledgement within a week. This is a student project maintained by one
person, so fixes are best effort and there is no bug bounty.

## What is in scope

- A package the CLI or Action reports as `safe` or skips when it should not, caused by a
  parsing or matching bug (for example a manifest trick that hides a dependency).
- Ways to make the analyzer write files, run package code or exhaust its limits.
- Anything that exposes data that row-level security should hide, in particular
  **unregistered invented package names**, which are kept private because they are a target
  list for attackers.
- Bypassing the `/api/check` limits, or using it to attack the registries.
- Secrets or credentials committed to this repository.

The Supabase project URL and the `sb_publishable_…` key in `cli/` and `web/lib/config.ts` are
public by design: they ship in every browser that loads the site, and row-level security limits
them to public data. Reports that only point them out are not vulnerabilities.

## Malicious packages

If you find a malicious package on PyPI or npm, report it to the registry first:

- PyPI: the **Report project as malware** link on the project page, or `security@pypi.org`.
- npm: the **Report malware** link on the package page on npmjs.com.

Do not send malware samples to this repository, and do not attach them to issues.

## Detection gaps

A malicious package that PhantomGate scored as `safe` is a known limit of static pattern
matching (see [analyzer/README.md](analyzer/README.md#limits)), not a vulnerability. Reports of
it are still welcome as ordinary issues, as long as they name the package and version rather
than attaching the files.
