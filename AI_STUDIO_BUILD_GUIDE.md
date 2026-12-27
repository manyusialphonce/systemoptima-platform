# SYSTEMOPTIMA — AI Studio Build Guide

> Read this file and the linked specifications before changing code. This repository is the single source of truth for product requirements and implementation decisions.

## Mission
Build SYSTEMOPTIMA as a production-oriented, globally useful developer engineering intelligence platform. It must help developers understand, assess, test, secure, diagnose, optimize, and continuously improve real software projects. It is not merely a code scanner, a chatbot, or a dashboard mockup.

## Repository rules
1. Work in the existing repository `manyusialphonce/systemoptima`. Do not create a replacement repository.
2. Start by inspecting the complete repository, branch, commit history, existing files, and current application state. Preserve working code and existing decisions.
3. Read `README.md`, all relevant files in `docs/`, and `docs/adr/` before implementation.
4. Treat product documents as requirements and target architecture; treat proposed technology choices as undecided until supported by an ADR and actual environment constraints.
5. Do not overwrite or delete existing work without explaining why and preserving required behavior.
6. Keep documentation in the repository. Update docs, ADRs, setup instructions, API contracts, security notes, and test evidence as implementation evolves.
7. Use small, reviewable commits. Never force-push. Do not change repository visibility.
8. Do not claim a feature is implemented because a screen, button, mock response, or static chart exists.

## Mandatory engineering sequence
UNDERSTAND → AUDIT → PLAN → IMPLEMENT → TEST → VERIFY → HARDEN → DOCUMENT.

Before coding:
- Inventory the repository and identify current state, missing capabilities, and constraints.
- Identify the smallest coherent implementation slice with real end-to-end value.
- Record material technology and security decisions in ADRs.
- Define acceptance criteria and tests before implementing each slice.

After coding:
- Run relevant tests, lint, type checks, builds, migrations, and security checks that actually exist.
- Fix failures rather than hiding or bypassing them.
- Inspect the diff for accidental changes, secrets, dead code, and fabricated data.
- Update docs and report exact commands/results, environment, commit, limitations, and unfinished work.

## Product principles
- Evidence before conclusions. Every material finding must link to evidence and the exact project revision or runtime context.
- Distinguish static analysis, dynamic tests, browser observations, infrastructure inspection, and operational telemetry.
- A public URL cannot reveal internal CPU, RAM, memory leaks, database query plans, or private infrastructure without instrumentation or authorized access.
- Report coverage, failed/skipped analyzers, unsupported inputs, confidence, freshness, and unknowns.
- Unknown and not assessed must never be shown as clean or passed.
- Never fabricate scores, findings, coverage, tests, telemetry, charts, savings, or project activity.
- AI-generated statements must be grounded in retrieved authorized evidence and identify hypotheses as hypotheses.
- Active security or load testing requires explicit, recorded, time-bounded authorization and scope.
- No destructive tests or automatic production changes.
- Remediation must follow: propose → show diff → human review/approval → isolated implementation → test → benchmark → verify → rollback if needed.

## Security requirements
Treat source repositories, uploaded archives, project scripts, package metadata, issue text, URLs, and telemetry as untrusted.
- Never execute customer source in the web/API process.
- Isolate analyzer/test workers and enforce CPU, memory, disk, process, timeout, and network egress limits.
- Defend archive extraction against traversal, symlink escape, decompression bombs, and excessive file counts.
- Prevent SSRF including redirects, DNS rebinding, private/link-local/loopback/metadata IP ranges, and non-HTTP schemes.
- Keep secrets server-side, encrypted, scoped, redacted from logs, reports, and model context.
- Enforce server-side workspace authorization on every read/write/search/export/background job.
- Protect against IDOR, injection, XSS, CSRF where applicable, replay, abuse, and resource exhaustion.
- Do not give AI or workers unrestricted shell, network, database, cloud, or production credentials.

## UX quality bar
Build a polished, coherent engineering workspace, not a generic AI template:
- Professional design system, excellent typography, clear hierarchy, deliberate density and spacing.
- Responsive desktop, tablet, and mobile layouts; light and dark themes.
- Useful sidebar/navigation, project context, search, filters, drill-down, and clear breadcrumbs.
- Real loading, empty, partial, error, success, offline, and permission states.
- Accessible keyboard behavior, visible focus, semantic controls, sufficient contrast, reduced motion, and screen-reader labels.
- Every visible control works or is disabled with a clear reason.
- Never use invented metrics or placeholder activity as real customer data.

## Implementation priorities
Use the roadmap in `docs/ROADMAP.md`. Prioritize a secure, real vertical slice over superficial breadth:
1. Application foundation, identity, workspace/tenant authorization, persistence, audit.
2. Project onboarding and secure source intake.
3. Real project discovery and a small number of real analyzers with evidence and coverage.
4. Findings lifecycle, filters, detail, traceability, and report export.
5. Security, API, tests, live application assessment with SSRF-safe scope controls.
6. Telemetry/performance, AI evidence-grounded copilot, remediation workflow, collaboration.

Do not build every navigation item as an empty page. Ship a small set of complete workflows, then expand.

## AI Studio workflow
Google AI Studio Build mode can import an existing GitHub repository, provide a live preview, sync changes with GitHub, and deploy supported web apps to Cloud Run. Use its current official documentation linked from `docs/REFERENCE_STANDARDS.md`; do not assume the UI or limits are unchanged.

When connecting GitHub:
- Import the existing `manyusialphonce/systemoptima` repository and its `main` branch.
- Confirm the repository and branch before editing.
- Enable two-way sync and check sync status before and after significant work.
- Never create a second repository or push to a different project.
- Review generated diffs and commits; do not blindly accept broad rewrites.
- Keep API keys and provider credentials in server-side secrets, never in client code.
- Verify the preview, build, tests, and deployment independently. A preview URL is not proof of production deployment.
- If AI Studio cannot perform a required task, state the limitation and leave a clear manual step; do not invent success.

## Required deliverables for each phase
- Implemented code and tests.
- Updated README and relevant docs.
- ADRs for material architecture/security choices.
- Migration and configuration instructions where applicable.
- A phase report containing commit SHA, files changed, commands run, exact test/build outcomes, manual verification, known issues, and next steps.
- Clear maturity labels: implemented, partial, planned, unavailable.

## Definition of done
A phase is complete only when its acceptance criteria pass, real persistence and authorization work where required, errors and partial states are handled, security controls are tested, documentation matches the implementation, and the evidence report is truthful.
