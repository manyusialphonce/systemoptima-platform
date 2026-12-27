# AI Studio Execution Workflow

## Before importing
1. Open the existing GitHub repository and confirm it is `manyusialphonce/systemoptima`.
2. Confirm the default branch is `main` and inspect its current files.
3. Read `AI_STUDIO_BUILD_GUIDE.md`, `README.md`, `docs/ROADMAP.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/ASSESSMENT_MODEL.md`, `docs/QUALITY_STRATEGY.md`, and the relevant module specifications.
4. Import the existing repository through AI Studio's GitHub import flow. Enable repository sync and confirm the selected repository/branch.

## Initial audit output
Before implementation, produce a concise repository audit:
- Existing files and actual runtime stack, if any.
- Existing application behavior and build/test commands.
- Current CI, deployment, environment variables, and integrations.
- Security and architecture gaps.
- Documentation inconsistencies.
- A prioritized plan with acceptance criteria.
Do not invent a stack or claim the repository already contains an application. If the repo is documentation-only, state that fact.

## Implementation loop
For each roadmap phase:
1. Select one coherent vertical slice.
2. Write acceptance criteria and test cases.
3. Make the smallest architecture decision needed; record it in an ADR.
4. Implement backend, persistence, authorization, frontend, and tests as one complete workflow where feasible.
5. Run tests, lint, type checks, build, migration checks, and security checks available in the project.
6. Inspect the live preview and verify the user journey manually.
7. Review the diff and ensure GitHub sync is current.
8. Update documentation and record exact evidence in a phase report.
9. Proceed to the next slice only after reporting blockers and verification accurately.

## GitHub sync discipline
- Confirm target repository and branch before the first write.
- Pull remote changes before editing if there is any sync divergence.
- Avoid simultaneous conflicting edits from AI Studio and other tools.
- Review generated commit messages and changed files.
- Never force-push or overwrite an unrelated commit.
- After sync, verify the changed files and commit SHA on GitHub.
- If a merge conflict occurs, stop and reconcile deliberately.

## Preview and deployment
- Preview is for development verification, not proof of production availability.
- Verify server-side API routes, database connectivity, authentication, and background work—not only visual rendering.
- Verify production configuration, secret injection, migrations, health checks, logging, and rollback before deployment.
- A deployment is complete only when the deployment provider reports success and the deployed URL is independently checked.

## Phase report template
- Phase and scope:
- Repository and branch:
- Commit SHA:
- Files changed:
- Architecture/ADR decisions:
- Acceptance criteria:
- Commands executed:
- Test results (passed/failed/skipped):
- Type check/lint/build:
- Security checks:
- Manual preview verification:
- Deployment verification (if applicable):
- Known limitations and risks:
- Remaining work:
- Next approved phase:

## Stop conditions
Stop and report rather than guessing when credentials, permissions, external billing, infrastructure, authorization, or provider capabilities are missing. Never insert fake records to make the dashboard appear complete. Use clearly labeled deterministic test fixtures only in test environments.
