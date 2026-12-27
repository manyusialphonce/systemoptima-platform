# API Design and Resource Contracts

**Status: Proposed conventions.** No live API is implemented or guaranteed by this document.

## Design principles
- Version externally consumed APIs.
- Use explicit resource-oriented paths and predictable HTTP semantics.
- Validate all input on the server.
- Enforce workspace authorization on every request.
- Return stable machine-readable error codes.
- Use pagination for collections.
- Use idempotency keys for expensive or externally impactful creation operations.
- Avoid exposing internal stack traces, secret values, or worker internals.

## Proposed resource groups
- Identity and session: account context and session lifecycle.
- Organizations and workspaces: membership, invitations, roles, and policy.
- Projects: project metadata, environments, source connections, and revisions.
- Assessments: creation, status, cancellation, and history.
- Findings: filtering, detail, triage, ownership, and verification.
- Evidence: authorized evidence metadata and protected artifact access.
- Remediation: proposals, workspaces, approvals, runs, and results.
- Integrations: connect, inspect, rotate, and disconnect.
- Reports: create, list, export, and revoke access.
- Notifications: inbox, preferences, and delivery status.

## Example route catalogue
These are illustrative route shapes only:
- GET /api/v1/workspaces
- POST /api/v1/workspaces
- GET /api/v1/workspaces/{workspaceId}/projects
- POST /api/v1/workspaces/{workspaceId}/projects
- GET /api/v1/projects/{projectId}
- POST /api/v1/projects/{projectId}/assessments
- GET /api/v1/assessments/{assessmentId}
- POST /api/v1/assessments/{assessmentId}/cancel
- GET /api/v1/assessments/{assessmentId}/findings
- GET /api/v1/findings/{findingId}
- POST /api/v1/findings/{findingId}/triage
- POST /api/v1/findings/{findingId}/remediation-proposals
- POST /api/v1/remediation-proposals/{proposalId}/approve
- GET /api/v1/reports/{reportId}

Do not implement these paths until request/response schemas and authorization policies are defined.

## Assessment creation contract
A request should identify project, immutable source revision or approved target, assessment profile, selected checks, environment, and authorization reference when active testing is involved. Server-side policy must validate that the requested profile is compatible with user permissions, target scope, and resource budgets.

Response should return an assessment identifier, current lifecycle state, creation timestamp, and status resource. It must not claim analyzers have completed.

## Common response metadata
Where useful include request ID, resource ID, creation/update timestamps, pagination cursor, and version. Use UTC timestamps in transport payloads.

## Error model
A normalized error should include:
- stable code
- concise human-readable message
- request/correlation ID
- field-level validation errors when relevant
- retryability indicator where meaningful

Never return raw exception text or secrets.

## Pagination and filtering
Use cursor pagination for large and changing collections. Define deterministic sort order. Bound page size. Validate filters and prevent expensive unbounded queries.

## Webhooks
Verify signatures, timestamp freshness, and replay protection. Make handlers idempotent. Process asynchronously where appropriate. Never trust webhook payloads as authorization for tenant actions.

## API security
Apply authentication, server-side authorization, request validation, rate limits, body limits, CSRF protection where applicable, safe CORS, and audit logging. Re-check permissions before report downloads and artifact access.
