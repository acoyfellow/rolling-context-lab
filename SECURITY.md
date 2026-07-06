# Security

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub Security Advisories after the repository is published. Until then, contact the maintainer directly rather than opening a public issue.

Include a minimal reproduction, affected version or commit, and expected impact. Please do not include real API keys or private transcripts.

## Data handling

The offline smoke experiment uses synthetic data and requires no credentials.

Live adapters send configured event content to the selected model provider. Review fixtures before running them. Do not use customer conversations, source code you cannot share, credentials, personal data, or production logs without an appropriate data-handling agreement.

Store credentials in environment variables. `.env` and `.env.*` are ignored except for `.env.example`. Local live results should use a `*.local.json` or `*.local.md` filename so they remain ignored.
