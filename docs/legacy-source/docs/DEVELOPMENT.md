# Development Guide

## Repository status
This repository currently contains product documentation only. No application runtime, package manager, framework, database, or deployment environment is established. Do not assume commands or environment variables until implementation adds them and updates this guide.

## Required workflow
UNDERSTAND → AUDIT → PLAN → IMPLEMENT → TEST → VERIFY → HARDEN → DOCUMENT.

Before changes: inspect the repository and behavior, identify architecture/security constraints, preserve working functionality, define a minimal safe plan, and identify acceptance tests.

After changes: run focused and full relevant tests, formatting, lint, type checks, and production build where configured. Inspect diffs for unrelated changes and secrets. Verify behavior, document limitations, and update relevant docs.

## Branching and commits
Use focused branches for substantial work. Keep commits descriptive. Do not force-push shared branches. Never commit credentials, private source archives, customer data, or local environment files. Use pull requests for review where possible.

## Code quality
Once code exists, enable formatting, linting, strict type checks where supported, server-side validation, cohesive modules, explicit interfaces, safe error handling, and dependency adapters. Avoid duplicated business rules, hidden global state, dead controls, and fake data presented as real.

## Configuration
Keep environment configuration outside source control. Provide a safe environment template without credentials. Validate required configuration at startup. Separate development, test, staging, and production.

## Database
Use versioned migrations. Review destructive changes and recovery plans. Test migrations against representative schema states. Use transactions appropriately. Never use production data locally without explicit approval and sanitization.

## Analyzer development
Each adapter documents supported languages/versions, input requirements, pinned tool version, execution command, resource/network needs, output schema, rule mapping, limitations, fixture tests, and failure behavior. An analyzer must not silently report clean success when it did not run.

## AI development
Retrieve only authorized evidence, minimize context, treat retrieved content as untrusted, distinguish facts from generated interpretation, validate structured output, and require approval for external side effects.

## Documentation
Update docs when behavior, architecture, security, data collection, permissions, API contracts, or operations change. Record material decisions in ADRs. Keep README capability claims aligned with code.

## Definition of done
Acceptance criteria met; relevant tests pass; security reviewed; errors and partial states handled; docs updated; no fake or unverified capability presented as implemented; final report states changes, tests, and remaining work.
