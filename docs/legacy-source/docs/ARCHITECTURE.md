# System Architecture

**Status: Proposed.** This is a technology-neutral target architecture. No framework, database, queue, cloud, or AI provider is confirmed by application code. Record implementation choices in ADRs.

## Goals
- Isolate untrusted project content and analysis execution.
- Separate interactive control-plane operations from resource-intensive workers.
- Support asynchronous assessments and repeatable evidence.
- Keep analyzers replaceable behind stable adapters.
- Enforce tenant authorization at every data boundary.
- Ground AI output in verified evidence.

## Logical components
1. Web application: onboarding, workspaces, projects, assessments, findings, reports, and settings.
2. API/control plane: authentication integration, authorization, project metadata, orchestration, policy, and audit.
3. Source ingestion: validates repository snapshots and uploaded archives, records revisions, and stores artifacts.
4. Job orchestrator: creates manifests, queues work, enforces policy, handles retries, and tracks status.
5. Isolated analysis workers: execute static tools, dependency checks, approved tests, and browser checks.
6. Analyzer adapters: normalize tool output while preserving original tool, version, rule, and evidence.
7. Evidence and findings service: stores evidence, findings, coverage, confidence, triage, and verification.
8. Integration service: source control, CI, observability, issue tracking, and notifications.
9. AI orchestration: retrieves only authorized evidence and generates grounded explanations.
10. Reporting service: produces access-controlled, redacted reports.
11. Observability and audit: captures platform metrics, traces, security events, and administrative actions.

## Data flow
A user declares project ownership and scope. The ingestion layer validates and stores an immutable source reference. The control plane creates an assessment manifest with revision, analyzers, permissions, and resource limits. The orchestrator dispatches work to isolated workers. Workers return logs, outputs, coverage, and execution metadata. Normalizers create evidence and findings. Scorecards are calculated only from eligible evidence. Users review findings and may request AI explanations. Approved remediation happens in an isolated workspace, followed by tests and verification.

## Trust boundaries
- Browser to API: authenticated transport, validation, CSRF protections where applicable, and rate limits.
- API to stores: service identities and tenant-aware authorization.
- Control plane to workers: signed expiring manifests and narrow artifact access.
- Worker to internet: deny by default; narrowly allowlist required services and authorized targets.
- Worker to target: approved host, port, method, rate, and time window only.
- AI to evidence: retrieval constrained to authorized project and workspace context.
- Reports: re-check authorization and redact before export.

## Worker isolation
Workers receive only the minimum source snapshot, a signed job manifest, required analyzer image, resource budget, and narrow result channel. They must not receive general database credentials, unrestricted cloud credentials, or unrelated tenant artifacts. Use disposable containers, microVMs, or equivalent isolation, non-root identities, ephemeral storage, and strict CPU, memory, disk, process, timeout, and egress controls.

## Domain boundaries
Identity and access; organizations and workspaces; projects and source connections; artifacts and revisions; assessment orchestration; analyzer registry and execution; evidence and findings; metrics and scorecards; remediation; integrations and credentials; notifications and audit; reports; AI context.

## Core entities
User, Organization, Workspace, Membership, Role, Project, SourceConnection, SourceRevision, Artifact, Assessment, AssessmentManifest, Analyzer, AnalyzerExecution, Evidence, Finding, FindingOccurrence, Scorecard, MetricObservation, RemediationProposal, RemediationRun, Verification, Integration, SecretReference, AuditEvent, Report.

## Assessment lifecycle
created, validating, queued, running, aggregating, completed. Alternative terminal states: failed, cancelled, partially completed, rejected. Partial outcomes must identify which analyzers succeeded, failed, timed out, or were skipped. Retries must be idempotent.

## Reliability
Use bounded retries, backoff, dead-letter handling, per-analyzer concurrency limits, queue backpressure, artifact lifecycle policies, and tested backups. Introduce independently deployed services only when workload, security, reliability, or team ownership justifies them.

## Open decisions
Frontend, backend, database, queue, object storage, worker isolation, authentication, AI provider, deployment, and telemetry stack require ADRs and implementation verification.
