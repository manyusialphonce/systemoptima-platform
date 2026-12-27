# Scoring and Finding Prioritization

## Purpose
Scorecards summarize selected evidence. They do not certify a system or replace detailed findings.

## Separate dimensions
Keep separate scorecards for code quality, architecture, security, performance, reliability, maintainability, testing, API quality, database design, and operational readiness. Do not combine dimensions until the component scores have sufficient coverage and documented comparability.

## Required model definition
Before a numeric score is released, document:
- Model identifier and version.
- Eligible checks and supported technology scope.
- Evidence quality requirements.
- Severity and impact weights.
- Duplicate handling.
- Coverage and missing-data behavior.
- Exclusions and known blind spots.
- Score direction and interpretation.
- Calibration and validation method.

## Missing evidence
Unknown is not zero risk. Not assessed is not a pass. If an analyzer fails, times out, or cannot inspect an input, show that explicitly and exclude it from any claim of successful coverage.

## Score presentation
Display score, coverage, assessment date, source revision, environment, model version, and material limitations together. Explain the main factors affecting the score. Keep critical findings visible even when an aggregate score is high.

## Finding prioritization
Prioritization should consider:
- Severity and plausible impact.
- Exploitability or likelihood, when supported.
- Exposure and affected asset criticality.
- Evidence confidence.
- Reachability and preconditions.
- Number of affected components.
- Existing compensating controls, if verified.
- Remediation effort range and regression risk.

Do not derive a precise business-loss estimate without customer-provided context and a defensible model.

## Suggested priority bands
- P0: urgent, confirmed severe exposure or safety issue requiring immediate owner attention.
- P1: high-impact issue with credible evidence and material exposure.
- P2: meaningful issue that should enter planned engineering work.
- P3: lower-impact improvement or hygiene item.
- Informational: observation or recommendation without a demonstrated defect.

Priority bands are operational labels, not universal severity taxonomies. The rationale must be visible.

## Effort estimates
Use ranges, state assumptions, and label estimates. Do not represent AI-generated effort guesses as commitments.

## Trend comparisons
Only compare results when source revision, analyzers, rule configuration, environment, and measurement conditions are sufficiently comparable. Preserve model version in historical records. A scoring-model change must not be presented as a product-health change.
