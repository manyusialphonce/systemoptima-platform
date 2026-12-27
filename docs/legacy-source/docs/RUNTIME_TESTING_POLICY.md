# Runtime Testing and Authorization Policy

## Purpose
Live testing can affect availability, data integrity, and third-party systems. Passive checks, functional checks, performance tests, and security probes require different controls.

## Testing modes
- Passive: TLS, redirects, headers, reachability, and public metadata. Still subject to SSRF and request limits.
- Functional: browser journeys, forms, and API requests. Requires authorized target and suitable test accounts/data.
- Performance: repeated requests, concurrency, load, and stress. Requires explicit authorization, workload limits, and a controlled window.
- Security probes: vulnerability checks, fuzzing, authentication testing, and exploit validation. Requires explicit authorization and strict scope.

Destructive tests, data deletion, denial-of-service tests, and production exploit attempts are disabled by default.

## Authorization record
Capture authorizing person/organization, authorization basis, exact hosts/IPs/ports/paths/API scope, exclusions, permitted methods and categories, request/concurrency/data limits, test window and timezone, environment, emergency contact, stop conditions, and test-account constraints.

Authorization must be explicit, recorded, time-bounded, and revocable. Entering a URL is not authorization for intrusive testing.

## Scope enforcement
- Allowlist every request and redirect.
- Reject destinations outside scope.
- Validate resolved destination addresses at connection time.
- Do not follow links to unapproved hosts.
- Block internal networks and metadata endpoints.
- Restrict protocols and ports.
- Enforce request, concurrency, duration, and bandwidth limits.
- Stop when configured safety thresholds are exceeded.

## Data safety
Prefer staging and customer-owned synthetic data. Avoid real customer records and secrets. Do not use state-changing methods unless explicitly authorized. Use minimum-privilege test accounts. Redact captured bodies and retain only what is necessary.

## Execution controls
Every active run must show a test plan and scope, require confirmation, apply a time/resource budget, support cancellation, and produce execution logs. Terminal states must distinguish completed, partial, blocked, failed, and cancelled.

## Reporting
Show authorized scope, authorization time, profile and tool versions, test window, requests or cases executed, limits, exclusions, errors, incomplete coverage, findings, and any safety stop.

A limited test with no findings must never be described as proof that a system is secure. If authorization is missing, expired, or ambiguous, block active testing.
