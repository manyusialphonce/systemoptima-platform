# Quality Strategy

## Objectives
SYSTEMOPTIMA must be reliable as a SaaS platform and as an analysis tool. Reporting uncertainty and failure accurately is part of quality.

## Test layers
- Unit: domain rules, parsers, normalizers, authorization, redaction, score calculations, and state transitions.
- Integration: database, migrations, queues, object storage, authentication, and external adapters.
- Contract: analyzer output schemas, APIs, webhooks, and integration compatibility.
- End-to-end: onboarding, workspace isolation, project connection, assessment, findings, remediation approval, and reports.
- Security: authentication, authorization, IDOR, SSRF, archive traversal, secret leakage, injection, rate limits, worker isolation, and prompt injection.
- Analyzer fixtures: known-positive, known-negative, clean, malformed, unsupported, and tool-failure cases.
- Performance/resilience: API latency, queue throughput, worker concurrency, storage, timeouts, retries, and recovery.
- Accessibility: automation plus keyboard, screen-reader, reduced-motion, and contrast review.

## Assessment correctness
Test known-positive and known-negative cases. Pin analyzer versions and configuration. Verify evidence points to the correct revision and location. Ensure coverage reflects actual execution and failed analyzers cannot be interpreted as clean results. Test deduplication, finding lifecycle, and score calculations with explicit vectors.

## Isolation and abuse
Test malicious archives, decompression bombs, symlink traversal, worker isolation, network egress, DNS rebinding, redirect-to-private-address, resource limits, cross-tenant access, and credential leakage across logs, reports, and AI prompts.

## CI gates
As code is introduced, run formatting, lint, type check, unit/integration tests, contract and fixture tests, dependency checks, secret scanning, static security checks, production build, migration validation, and container/IaC scanning as applicable. Critical checks fail the pipeline. Exceptions require an owner, rationale, and expiry.

## Release blockers
Do not release with unverified tenant isolation, critical authentication/authorization defects, exposed secrets, worker escape, SSRF bypass, fabricated findings/scores, active tests outside approved scope, untested production restore, or missing incident/rollback ownership.

## Test data
Use deterministic synthetic fixtures. Never put customer source, secrets, or telemetry in public fixtures. Ensure sample data cannot be mistaken for real connected projects or scan results.

## Verification report
Record commit/revision, environment and tool versions, commands, test counts and outcomes, build/type-check results, security checks, manual verification, limitations, and known issues. Never report a test as passing unless it was executed and inspected.
