# Repository Working Rules

These rules apply to coding assistants and contributors working in this repository.

## 1. Source of truth

The live GitHub repository is the canonical project record. Chat history, model memory, and informal summaries are not authoritative.

Before proposing or making changes, read:
1. docs/PROJECT_STATUS.md
2. docs/roadmap/ROADMAP.md
3. docs/product/REQUIREMENTS.md
4. docs/architecture/OVERVIEW.md
5. docs/DECISIONS.md
6. docs/PROGRESS_LOG.md

Also inspect the current main branch commit, working tree contents, and latest relevant GitHub Actions runs. Do not assume a previous chat's reported status is still current.

## 2. Required work cycle

For every implementation session:
1. Reconcile the live repository and CI with PROJECT_STATUS.md.
2. Select the next task from the current status file and the canonical roadmap.
3. Make the smallest coherent change that advances the active phase.
4. Run relevant local tests and checks when available.
5. Verify the resulting GitHub Actions run after pushing.
6. Update PROJECT_STATUS.md with the real phase, blockers, commit, test evidence, and next action.
7. Append a dated entry to PROGRESS_LOG.md.
8. Update DECISIONS.md when a material architecture or product decision changes.

Prefer one coherent commit for code and its progress documentation. Never claim a change was committed unless GitHub confirms the commit.

## 3. Phase and evidence rules

Allowed phase states:
- NOT_STARTED
- IN_PROGRESS
- BLOCKED
- DONE
- DEFERRED

A phase may be marked DONE only when every exit criterion in the roadmap is satisfied and evidence is linked or recorded. Creating a file, writing code, or proposing a design is not by itself proof of completion. Distinguish tests that passed, failed, were skipped, or were not run.

Never hide a blocker or describe an unverified test as successful. The current snapshot is in docs/PROJECT_STATUS.md; update it whenever new evidence is obtained.

## 4. Product and safety boundaries

- Initial scope: Base, spot DEX, local-first development, Backtesting and Paper Trading.
- No leverage in the initial scope.
- No wallet, private key, seed phrase, signer, transaction broadcast, or live execution in the MVP.
- Every future order path must pass the independent Rust risk gate.
- Risk-engine error, missing input, stale data, or invalid configuration must fail closed.
- Do not put secrets, wallet credentials, private keys, or seed phrases in the repository or logs.
- Do not add a paid API, RPC, database, hosting service, subscription, or resource upgrade without explicit owner approval.
- The optional live pilot is a separate approval gate and must never be enabled implicitly.

## 5. Architecture boundaries

- Python owns research, feature generation, strategy orchestration, backtesting, APIs, and analytics.
- Rust owns deterministic, side-effect-free risk validation.
- Start as a modular monolith; do not split services or add distributed infrastructure without measured need.
- Keep strategy generation separate from order authorization and execution.
- Vercel is intended for the dashboard; Render is intended for API and/or long-running workers when that phase is reached. Do not run a permanent trading loop as a short-lived serverless function.

## 6. Documentation discipline

- PROJECT_STATUS.md is the current snapshot.
- ROADMAP.md is the implementation order and phase exit criteria.
- PROGRESS_LOG.md is append-only history.
- DECISIONS.md is the architecture/product decision record.
- AI_HANDOFF.md is the new-chat bootstrap procedure.
- Keep these files consistent. If scope or sequence changes, update the roadmap and record the reason in DECISIONS.md.
