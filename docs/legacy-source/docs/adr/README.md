# Architecture Decision Records

ADRs capture significant technical decisions and their reasoning.

## When to write
Create an ADR for decisions affecting system boundaries, runtime/framework/database/queue/storage, authentication and tenant isolation, worker isolation, AI providers and data processing, deployment/scaling, or retention/encryption.

## Naming
Use sequential identifiers such as 0001-short-decision-title.md.

## Template
- Title and identifier
- Status: Proposed, Accepted, Superseded, or Deprecated
- Date and decision owners
- Context and constraints
- Decision
- Alternatives considered
- Consequences, trade-offs, risks, and follow-up work
- Verification plan

## Rules
Accepted ADRs remain immutable; supersede them with a new ADR. Link implementation and operational docs. Do not record secrets or customer details. Mark assumptions explicitly. An ADR does not replace tests or security review.

## Current status
No implementation technology decisions have been accepted in this repository. Create initial ADRs when the first implementation stack and trust-boundary choices are evaluated.
