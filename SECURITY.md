# Security Policy

## Scope

This policy covers the six public `@osnova-cpq/*` npm packages published from `https://github.com/osnova-cpq/osnova-sdk`:

- `@osnova-cpq/api-types`
- `@osnova-cpq/client`
- `@osnova-cpq/client-react`
- `@osnova-cpq/configurator`
- `@osnova-cpq/cli`
- `@osnova-cpq/visual-resolver`

It also covers the Osnova CPQ hosted API services these packages call (evaluation, assets, quotes, and agents/MCP).

## Reporting a Vulnerability

**Do not open a public GitHub issue on `https://github.com/osnova-cpq/osnova-sdk` for an unpatched security vulnerability.**

Send vulnerability reports by email to **hello@osnovacpq.com** with a subject line starting with `Security:`.

Please include:

- The affected package name and version (or API endpoint)
- A description of the vulnerability and its potential impact
- Steps to reproduce or a minimal proof of concept
- Any suggested fix or mitigation, if you have one

If you are reporting an actively exploited vulnerability or a severe incident affecting security, say so in the subject line (for example, `Security: urgent — ...`).

## What We Answer and When

- **Acknowledgement:** within **3 business days** of receipt, and within **24 hours** for an actively exploited vulnerability or a severe incident.
- **Status / triage update:** within **7 calendar days**, confirming whether we could reproduce the issue, our assessment of severity, and expected remediation steps.
- **Coordinated disclosure:** we ask that you allow time to investigate and ship a fix before disclosing publicly. Once a fix or mitigation is available, we publish notices on `https://docs.osnovacpq.com/changelog`, through npm advisories where applicable, and by email to affected API key owners.

Please note that there is no paid bug bounty program at this time.

## Supported Versions

Security updates are provided for the current `1.x` line of the `@osnova-cpq/*` packages for as long as the `/v1/` HTTP contract is supported, with at least **90 days'** advance notice before end of support.

| Version | Security updates |
| --- | --- |
| `1.x` | Supported (while `/v1/` is supported; at least 90 days' notice before end of support) |
| `< 1.0.0` | Not supported |
