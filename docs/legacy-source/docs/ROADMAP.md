# Delivery Roadmap

This roadmap is a proposed sequence, not a claim that any phase is complete.

## Phase 0 — Repository and engineering foundation
Deliver repository conventions, ADRs, threat model, data classification, CI gates, and secret scanning.
Exit: documented setup works; CI validates configured checks; no secrets committed; initial architecture and security decisions reviewed.

## Phase 1 — Product shell and identity
Deliver responsive shell, design system, authentication, workspaces, roles, project CRUD, persistence, authorization, and audit foundation.
Exit: tenant isolation tests pass; core flows use real persistence; accessible states are verified.

## Phase 2 — Source intake and discovery
Deliver repository connection, secure archive upload, immutable revisions, language/framework detection, and project inventory.
Exit: archive security tests pass; basic discovery executes no project scripts; evidence is traceable.

## Phase 3 — Static analysis and findings
Deliver analyzer registry, isolated workers, initial analyzers, dependency inventory, normalized evidence, findings, and coverage.
Exit: findings are reproducible; unsupported inputs and analyzer failures are visible; isolation and resource limits are tested.

## Phase 4 — Security intelligence
Deliver secret detection/redaction, supported SAST/configuration checks, SBOM, license inventory, and remediation guidance.
Exit: fixture tests pass; secret redaction is verified end-to-end; severity and confidence are separate.

## Phase 5 — API, database, and test intelligence
Deliver OpenAPI and contract checks, supported route discovery, schema/migration analysis, test discovery, and isolated test execution.
Exit: tool versions and configurations are stored; database access is opt-in and least-privilege.

## Phase 6 — Live application and browser testing
Deliver SSRF-safe URL intake, TLS/header checks, browser journeys, accessibility checks, and active-test authorization.
Exit: redirect and DNS rebinding protections pass; out-of-scope targets are blocked; test scope and limits are reported.

## Phase 7 — Performance and reliability
Deliver bounded API tests, browser performance, optional telemetry integrations, and release readiness checks.
Exit: metrics include environment, time range, workload, and source; public URL checks are not misrepresented as internal telemetry.

## Phase 8 — AI Engineering Copilot
Deliver authorized evidence retrieval, finding explanations, project Q&A, and remediation/test-plan drafting.
Exit: claims link to evidence; missing evidence is acknowledged; AI cannot bypass approval or authorization.

## Phase 9 — Optimization and verification
Deliver isolated remediation workspace, diffs, approval, tests, benchmarks, before/after evidence, and rollback.
Exit: no direct production writes; approvals are auditable; comparable measurements verify outcomes.

## Phase 10 — Collaboration and intelligence
Deliver finding workflow, scheduled assessments, regression detection, notifications, integrations, reports, and workspace policies.
Exit: alerts are based on verified events; report access and exports are tested.

## Phase 11 — Production readiness
Deliver load/resilience testing, backup/restore validation, incident response, privacy/legal review, runbooks, rollback, and support.
Exit: quality gates pass; known limitations and accepted risks are documented; operational ownership exists.

## Prioritization
Security foundations, tenant isolation, source safety, and evidence integrity precede feature breadth. A small number of reliable analyzers is more valuable than a large interface of unverified features.
