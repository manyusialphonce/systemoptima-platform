# Functional Scope

This is the intended capability catalogue, not proof that the features are implemented.

## Project intake and workspace
- Workspaces, projects, members, roles, ownership, and audit history.
- Authorized GitHub and GitLab repository connections.
- Secure source archive upload with size, file-count, and decompression limits.
- Live application URLs and API specifications as separate inputs.
- Immutable source revision and assessment history.

## Project discovery
- Languages, frameworks, package managers, build systems, and runtime hints.
- Directory, module, service, entry-point, and dependency inventory.
- Dependency cycles and coupling indicators where supported.
- Confidence and unsupported file visibility.

## Code and architecture intelligence
- Static diagnostics, complexity, duplication, maintainability, and supported dead-code checks.
- Module boundaries, dependency graphs, layering rules, and architecture drift indicators.
- Findings tied to exact revision, file, and line where available.
- Heuristic conclusions clearly distinguished from deterministic tool output.

## Security
- Secret detection and redaction.
- Dependency vulnerability and software supply-chain checks.
- Supported SAST, container, configuration, and infrastructure-as-code checks.
- Authentication, authorization, session, and API security indicators.
- OWASP/CWE mapping when justified by evidence.
- SBOM and license inventory.

## Performance and reliability
- Static performance anti-patterns.
- Browser-based frontend performance and Core Web Vitals.
- API latency and throughput under approved test profiles.
- Load testing only with explicit authorization and bounded limits.
- CPU, memory, garbage collection, and leak analysis only with instrumentation or telemetry.
- Database analysis only with schema, query logs, plans, or authorized access.

## API and database intelligence
- OpenAPI ingestion, schema validation, contract consistency, and breaking-change detection.
- Route discovery from source where supported.
- Scoped endpoint testing, rate-limit and error-handling checks.
- Schema, relationship, constraint, index, and migration inspection.
- Query-plan and slow-query analysis when evidence is available.

## Testing and delivery
- Test framework discovery and isolated approved test execution.
- Test outcomes, coverage from actual coverage tools, and repeated flaky-test observations.
- Docker, CI workflows, deployment manifests, and IaC inspection.
- Release, rollback, health-check, and configuration hygiene indicators.

## Live application assessment
- Reachability, TLS, redirects, headers, and publicly observable behavior.
- Browser journeys, accessibility, responsive behavior, broken links, and client-side errors.
- SSRF protections, route coverage, and authorized scope reporting.

## AI Engineering Copilot
- Evidence-grounded explanations and project Q&A.
- Finding summaries, remediation plans, and test plans.
- Citations to finding IDs, paths, tool outputs, and telemetry.
- Explicit acknowledgement of missing evidence; no fabricated repository facts.

## Optimization workspace
- Proposed patches and diffs in isolated workspaces.
- Review and approval before commits or pull requests.
- Relevant tests, benchmarks, before/after comparisons, and rollback.
- No automatic production modifications.

## Technical debt, monitoring, collaboration, reports
- Prioritized debt register with impact, confidence, owner, and effort range.
- Scheduled assessments, comparable trend tracking, and verified regression alerts.
- Finding assignment, comments, issue integrations, engineering standards, and policy profiles.
- Technical, executive, security, performance, architecture, and release reports.

## Capability contract
Every exposed capability must declare current maturity, required inputs and permissions, supported technologies, execution mode, evidence produced, security limits, known exclusions, and tests proving behavior.
