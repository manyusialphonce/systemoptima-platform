# Core Domain Model

**Status: Proposed logical model.** This is not a finalized physical database schema. Physical tables, indexes, constraints, and migrations must follow an accepted database ADR.

## Tenant boundary
Organization owns one or more Workspaces. A Workspace contains members, projects, policies, integrations, assessments, reports, and audit events. Every tenant-owned object must be authorized through its workspace relationship. Do not rely on client-supplied workspace IDs as proof of access.

## Core entities

### Identity and workspace
- User: authenticated identity and account preferences.
- Organization: top-level customer or team boundary.
- Workspace: collaboration, policy, project, and data-isolation boundary.
- Membership: user-to-workspace relationship.
- Role and Permission: named role plus explicit allowed actions.
- Invitation: expiring invitation with single-use acceptance.

### Project and source
- Project: product/system being assessed; belongs to a workspace.
- SourceConnection: authorized source-control integration and repository reference.
- SourceRevision: immutable commit/ref metadata used for an assessment.
- Artifact: uploaded archive, source snapshot, specification, log, or report.
- ProjectEnvironment: declared environment such as local, staging, or production; stores no credentials directly.

### Assessment
- Assessment: user-visible assessment run and lifecycle.
- AssessmentManifest: immutable execution plan, scope, selected analyzers, policies, limits, and source revision.
- Analyzer: registered tool adapter, supported inputs, version policy, and capabilities.
- AnalyzerExecution: one analyzer's execution attempt, status, timing, resource use, and result reference.
- Evidence: normalized traceable observation.
- Finding: normalized issue or risk.
- FindingOccurrence: appearance of a finding in a particular assessment and location.
- Scorecard: versioned aggregate computed from eligible evidence.
- MetricObservation: measured value with units, environment, time range, and provenance.

### Remediation
- RemediationProposal: proposed change plan and rationale.
- RemediationWorkspace: isolated branch or workspace for changes.
- RemediationRun: execution of approved changes and tests.
- Verification: result linking the original finding to a repeatable verification procedure.

### Governance and integrations
- Integration: provider, scopes, connection status, and external identifiers.
- SecretReference: pointer to protected secret storage; never plaintext credentials.
- AuditEvent: append-oriented record of security and administrative actions.
- Report: generated artifact with scope, source assessment, redaction policy, and access metadata.
- Notification: user-visible message with delivery and read state.

## Relationships
- Organization has many Workspaces.
- Workspace has many Memberships and Projects.
- Project has many SourceConnections, SourceRevisions, Environments, and Assessments.
- Assessment references exactly the source revision and manifest used.
- Assessment has many AnalyzerExecutions, Evidence records, Findings/Occurrences, and Scorecards.
- Evidence can support one or more Findings.
- Finding can have occurrences across many Assessments.
- Finding may have RemediationProposals and Verifications.
- Workspace owns Integrations, Reports, Policies, and AuditEvents.

## Data integrity requirements
- Use immutable identifiers and explicit foreign keys.
- Preserve source revision and analyzer version for reproducibility.
- Use idempotency keys for assessment creation and webhook processing.
- Use stable finding fingerprints with collision handling.
- Prevent duplicate active jobs for the same idempotency key.
- Keep audit events append-only from ordinary application paths.
- Define deletion behavior for parent entities and derived artifacts.
- Use optimistic concurrency or equivalent safeguards for collaborative edits.
- Store timestamps in UTC and render them in the user's selected timezone.

## Security requirements
Every query and mutation involving tenant-owned records must include server-side workspace authorization. Background jobs must carry a signed workspace/project scope and re-check access before sensitive actions. Object-storage keys must not be treated as authorization. Search indexes and AI retrieval must preserve the same tenant boundary.

## Open questions
The final schema depends on selected database, retention requirements, expected assessment volume, and multi-region needs. Resolve those through ADRs and load-tested access patterns.
