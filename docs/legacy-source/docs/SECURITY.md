# Security Requirements and Threat Model

SYSTEMOPTIMA processes source code, credentials, URLs, reports, and potentially sensitive telemetry. Security is a release requirement, not an optional enhancement.

## Threat scenarios
Consider malicious archives, hostile repository scripts, compromised dependencies, cross-tenant access, SSRF through URLs and redirects, leaked credentials, unsafe AI prompt content, active-test abuse, compromised workers, and resource exhaustion.

## Identity and authorization
- Use a trusted authentication mechanism and secure sessions.
- Enforce server-side authorization for every project, artifact, assessment, report, and integration operation.
- Apply deny-by-default workspace roles and least privilege.
- Prevent IDOR by validating membership and ownership, not merely record IDs.
- Support session revocation and credential rotation.
- Audit permission and membership changes.

## Secrets
- Never place credentials in source, client bundles, URLs, logs, or AI prompts.
- Store integration credentials encrypted and use minimum scopes.
- Redact tokens, passwords, private keys, and connection strings.
- Do not persist discovered secrets as plaintext evidence.
- Provide revocation and rotation paths.

## Source and archive safety
- Treat all repository content as untrusted.
- Validate archive type, size, file count, nesting, and decompressed size.
- Reject traversal paths, absolute paths, and symlinks escaping extraction roots.
- Defend against decompression bombs and parser exploits.
- Use ephemeral isolated storage.
- Do not execute project scripts during basic static analysis.
- Disable package lifecycle scripts unless an approved test requires them.
- Apply CPU, memory, disk, process, and wall-clock limits.

## Worker isolation
- Use disposable containers, microVMs, or equivalent strong isolation.
- Run as non-root with restricted capabilities.
- Never mount host Docker sockets or sensitive host paths.
- Deny network egress by default.
- Do not give workers control-plane database or broad cloud credentials.
- Destroy worker environments after completion or timeout.

## SSRF and network controls
- Restrict schemes, ports, protocols, redirects, response sizes, and timeouts.
- Block loopback, private, link-local, multicast, reserved, and cloud metadata ranges.
- Resolve and validate destination IPs at connection time.
- Revalidate every redirect and DNS resolution to reduce rebinding risk.
- Enforce egress restrictions at network level as well as application level.

## Application and API security
Validate server-side inputs; use parameterized queries; configure secure cookies, CORS, security headers, and CSRF protection where applicable. Protect against injection, XSS, IDOR, request smuggling, and mass assignment. Rate-limit authentication, uploads, project creation, scheduling, and expensive operations. Do not expose stack traces or secrets in errors.

## AI security
Treat repository text, comments, web pages, and issue descriptions as untrusted data, not instructions. Constrain retrieval to authorized context. Redact secrets before external model processing. Do not provide unrestricted shell, network, or production credentials to AI tools. Require human approval for patches and external side effects.

## Remediation
Generate changes in isolated branches/workspaces, show diffs, run tests, require explicit approval, preserve rollback, and audit actions. Never deploy to production automatically.

## Data protection
Encrypt data in transit and at rest. Minimize source, logs, and telemetry collection. Apply retention and deletion controls described in DATA_GOVERNANCE.md.

## Audit events
Record authentication/security events, role changes, repository connections, artifact access/export/deletion, assessment execution, active-test authorization, remediation approvals, integration credential changes, and administrative access. Do not put raw secrets in audit logs.

## Release gates
Tenant isolation, archive validation, SSRF protection, worker isolation, secret redaction, authorization, dependency/container checks, backups, incident response, and credential rotation must be verified before public production launch. Critical issues require explicit risk ownership and expiry if temporarily accepted.

## Incident response
Define detection, triage, containment, evidence preservation, customer communication, credential rotation, remediation, and post-incident review before processing production customer data.
