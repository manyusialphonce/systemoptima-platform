# Release Readiness Checklist

This checklist must be completed with evidence for each production release. Items not applicable require a reason; unchecked items are not assumed complete.

## Product and UX
- [ ] Release scope and known limitations documented.
- [ ] No dead controls or fake data presented as live results.
- [ ] Empty, loading, partial, error, and success states reviewed.
- [ ] Responsive behavior checked on supported screen sizes.
- [ ] Keyboard and accessibility checks completed.
- [ ] Capability maturity labels match implementation.

## Identity and authorization
- [ ] Authentication and session behavior tested.
- [ ] Workspace and project authorization tested server-side.
- [ ] Tenant isolation and IDOR tests pass.
- [ ] Sensitive actions require appropriate confirmation.
- [ ] Audit events are recorded and access-controlled.

## Source and worker safety
- [ ] Archive traversal and decompression protections tested.
- [ ] Untrusted source is not executed in the API process.
- [ ] Worker isolation, non-root execution, quotas, and timeouts verified.
- [ ] Network egress restrictions verified.
- [ ] Temporary artifacts follow retention policy.

## Assessment integrity
- [ ] Findings link to evidence and source revision.
- [ ] Analyzer failures and unsupported inputs are visible.
- [ ] Coverage denominators are defined.
- [ ] Scores use a versioned and tested model.
- [ ] Unknown/unassessed is not treated as pass.
- [ ] Runtime measurements include environment and workload context.

## Runtime testing
- [ ] Active test authorization and scope are recorded.
- [ ] SSRF, redirect, DNS rebinding, and private-network protections tested.
- [ ] Rate, duration, and concurrency limits enforced.
- [ ] Stop/cancel behavior verified.
- [ ] Destructive testing remains disabled unless separately authorized.

## AI and remediation
- [ ] Retrieval enforces tenant and project permissions.
- [ ] Prompt injection and secret minimization tested.
- [ ] Material claims cite evidence.
- [ ] AI cannot bypass approval or production controls.
- [ ] Remediation diffs are reviewed and tests run in isolation.

## Data and operations
- [ ] Retention, deletion, and disconnect behavior documented.
- [ ] External providers and data sharing disclosed.
- [ ] Secrets are managed and rotation path tested.
- [ ] Backups and restoration tested.
- [ ] Monitoring, alerting, incident response, and rollback ownership confirmed.
- [ ] Load and resilience results reviewed.

## Verification record
- Release version and commit:
- Environment:
- Reviewer:
- Date:
- Test report:
- Known risks and accepted exceptions:
- Rollback decision owner:
