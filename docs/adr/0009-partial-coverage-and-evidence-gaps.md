# 0009: Partial check coverage and review evidence gaps

## Status

Accepted.

## Context

`focusIndicators`, `stateContrast` and `focusNotObscured` stop at `MAX_FOCUS_CHECKS` controls per page and state. Before this change, the controls past the limit appeared only in free-text notes. Review preparation reads only the top-level light DOM and tries only generic actions, but its bundles did not say which frames, shadow roots or component interactions it left out, so an imported review could report `complete` coverage despite known gaps.

## Decision

- In `src/checks.ts`, `markLimitedControls` marks the controls and collects selectors for the ones past the limit in one page evaluation, so `total` and `skipped` come from the same snapshot. `PartialCheck` reports `selected`, not a tested count, because a selected control can still be unmeasurable. The existing notes stay unchanged for the terminal summary.
- A limited check ran, so it is reported in `partialChecks`, never as an `untested` evaluation. `counts.checksNotRun` keeps counting whole checks that did not run, with their reasons.
- In `src/interaction-review.ts`, `GAP_KINDS` and `EvidenceGap` define the retained `gaps` list. Frame and shadow-root gaps reuse `pageScope` from `src/checks.ts` with the review's component selectors, grouped by page and kind. An interaction gap is recorded for a retained component when no action was recorded or its trace function marks behaviour it could not exercise. It does not guess at roles or add actions.
- In `src/html-review.ts`, `gaps` is an optional evidence field so bundles prepared earlier keep importing with their hashes unchanged. `src/feedback.ts` treats retained components without traces as gaps for those bundles.

Sources: `test/checks.test.ts`, `test/report.test.ts`, `test/html-review.test.ts`, `test/interaction-review.test.ts`, `docs/report-schema-v4.md`.

## Consequences

Coverage `status` is `partial` whenever a known gap exists. Gaps and skipped controls are untested coverage, not defects, and they do not change exit codes.
