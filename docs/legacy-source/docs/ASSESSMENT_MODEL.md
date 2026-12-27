# Assessment and Evidence Model

## Purpose
Represent what the platform knows, how it knows it, and what it could not assess. Traceability and uncertainty take priority over simplistic grades.

## Assessment dimensions
Code quality, architecture, security, performance, reliability, maintainability, testing, API quality, database design, delivery readiness, accessibility, and frontend quality. A dimension may be unscored when evidence is insufficient.

## Evidence record
Capture evidence ID, assessment ID, project and revision, analyzer and version, original rule ID, evidence type, location, factual observation, protected raw-artifact reference, timestamp, environment, confidence, and limitations.

Evidence types:
- Static: source, configuration, dependencies, manifests, static analyzer output.
- Dynamic: test or runtime observations.
- Browser: rendered UI, navigation, network, accessibility, and frontend measurements.
- Infrastructure: deployment configuration or authorized infrastructure inspection.
- Telemetry: connected operational metrics, logs, and traces with time range and sampling.
- Manual: authorized reviewer observation with author, timestamp, and rationale.

## Finding record
Each finding should include stable ID and fingerprint, title, category, severity and rationale, affected component and location, evidence references, root-cause hypothesis, impact, confidence, remediation, verification procedure, status, first/last seen, assessment references, owner, and due date where applicable.

Severity and confidence are separate. Severity describes potential impact; confidence describes strength of evidence.

Suggested statuses: new, confirmed, accepted risk, false positive, in progress, fixed, verified, reopened. A finding becomes verified only after its defined verification procedure passes.

## Coverage
Every assessment reports accepted inputs, files/languages/modules/routes/resources considered, analyzers selected/executed/skipped/failed/timed out, unsupported formats, exclusions, access limitations, unavailable telemetry, resource limits, and completion state.

Every percentage must define its denominator. Percentage of supported files scanned is not percentage of total system risk.

## Confidence
- High: deterministic tool output or reproducible direct observation.
- Medium: strong indicators with assumptions or incomplete context.
- Low: heuristic inference requiring validation.

Confidence must be justified by rules or reviewer rationale, not invented by an AI model.

## Scorecards
Before introducing a numeric score, document eligible checks, weights, severity treatment, evidence requirements, coverage adjustment, missing-data behavior, exclusions, model version, and interpretation. Unknown must not become a passing score. Show Not assessed when evidence is absent. Display coverage beside scores. A single overall score must not hide critical findings or low coverage.

## Comparisons
Compare only when project/revision, analyzer versions, environment, workload, routes, and configuration are sufficiently comparable. Label incomparable results. A finding disappearing from a scan is not proof of remediation unless the relevant check ran successfully and verification passed.

## Deduplication
Use stable fingerprints based on rule, normalized location, component, and relevant evidence. Preserve occurrences across assessments. Do not merge distinct issues because titles look similar.

## AI explanations
AI may summarize evidence but must link material claims to evidence IDs, distinguish facts from hypotheses, acknowledge missing evidence, avoid synthetic findings, and never change severity, status, or scores without a validated rule or authorized human action.
