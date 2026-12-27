# Data Governance

## Scope and classification
SYSTEMOPTIMA may process source code, repository metadata, credentials, application URLs, test results, reports, and telemetry.

| Class | Examples | Handling |
|---|---|---|
| Public metadata | Public repository and package metadata | Standard access controls |
| Customer confidential | Private source, architecture, internal API specs | Restricted workspace access |
| Sensitive operational | Logs, traces, infrastructure details | Minimize, redact, restrict, time-limit |
| Secrets | Tokens, passwords, private keys | Protected secret storage only; never ordinary evidence |
| Personal data | Account details and captured test data | Minimize and apply applicable requirements |
| Derived data | Findings, scorecards, reports | Access-controlled and linked to evidence |

## Minimization
Collect only what is needed for the declared assessment. Prefer metadata and focused excerpts over full source. Avoid request/response bodies unless required and authorized. Redact secrets and personal data before logs, AI processing, or reports. Customer source and telemetry must not be used for model training by default.

## Access
Enforce workspace authorization on every read, write, search, and export. Restrict raw source and worker artifacts more tightly than summary findings. Log sensitive artifact access. Prevent cross-tenant retrieval in databases, object storage, search indexes, and AI context.

## Storage
Encrypt traffic and persistent storage. Protect keys separately. Use short-lived signed artifact access rather than public object URLs. Never store credentials in ordinary project metadata. Define key rotation and revocation.

## Retention
Retention periods must be configurable and documented before production. Define separate lifetimes for source snapshots, temporary worker files, analyzer logs, raw evidence, findings, runtime captures, reports, audit records, and integration credentials. Delete temporary worker artifacts promptly unless a documented user-visible retention option applies.

## Deletion and disconnect
A deletion workflow should verify authorization, stop scheduled jobs, revoke integration access, remove or queue deletion of source and derived data, invalidate caches and indexes, record completion and exceptions, and explain backup expiry behavior. Do not claim deletion until replicas, caches, and backups are understood.

Disconnecting an integration must revoke credentials and stop future synchronization.

## External providers
Before sending data to an external provider, identify data categories, minimize and redact content, review retention/training terms, assess contractual and regional requirements, and provide configuration to disable external processing where practical.

## Residency and legal obligations
Data residency, cross-border transfers, privacy notices, contracts, and statutory requirements require review for each launch jurisdiction. This document is an engineering baseline, not legal advice or a compliance certification.

## Transparency
Disclose what is collected, why, which third parties process it, retention periods, and how users can disconnect or request deletion.
