# 0009: Partial check coverage and review evidence gaps

## Status

Accepted.

## Context

`focusIndicators`, `stateContrast` and `focusNotObscured` stop at `MAX_FOCUS_CHECKS` controls per page and state. Before this change, the controls past the limit appeared only in free-text notes. Review preparation reads only the top-level light DOM and tries only generic actions, but its bundles did not say which frames, shadow roots or component interactions it left out, so an imported review could report `complete` coverage despite known gaps.

## Decision

- In `src/checks.ts`, `markLimitedControls` selects controls and collects selectors for those beyond the limit in one page evaluation. This keeps `total` and `skipped` tied to the same snapshot. `UNIQUE_SELECTOR` drops an ambiguous block ID or element ID before building a positional selector.
- `controlCoverage` reports `selected` and `measured` separately for all three checks. A selected control may be impossible to measure. The terminal summary uses the measured count. When the limit excludes controls, `partialChecks` lists them. When the check has selected controls but measures none, it also records an `untested` evaluation that counts towards `counts.checksNotRun`.
- In `partialChecks`, `colorScheme` keeps light and dark entries distinct when a scenario ID replaces `state`.
- 2026-12-12: Trace functions call `focusOn` before sending keys and record an interaction gap when focus does not reach the control. Keys sent after a confirmed focus are kept as observed behaviour, even when focus then moves elsewhere.
- 2026-12-12: `pageScope` recognises frames by `localName`, because `instanceof` fails for elements from another frame's realm. It reports a malformed frame address as invalid, gives only the scheme for non-web addresses such as `data:`, clips titles and paths to 200 characters, and lists at most 20 unavailable frames. Declarative closed shadow roots bypass `attachShadow`; Check does not try to detect them.
- In `src/interaction-review.ts`, `GAP_KINDS` and `EvidenceGap` define the retained `gaps` list. Frame and shadow-root gaps reuse `pageScope` from `src/checks.ts` with the review's component selectors, grouped by page and kind. An interaction gap is recorded for a retained component when no action was recorded or its trace function marks behaviour it could not exercise. It does not guess at roles or add actions.
- In `src/html-review.ts`, `gaps` is an optional evidence field so bundles prepared earlier keep importing with their hashes unchanged. `src/feedback.ts` treats retained components without traces as gaps for those bundles.

Sources: `test/checks.test.ts`, `test/report.test.ts`, `test/html-review.test.ts`, `test/interaction-review.test.ts`, `docs/report-schema-v4.md`.

## Consequences

Coverage `status` is `partial` whenever a known gap exists. Gaps and skipped controls are untested coverage, not defects, and they do not change exit codes.
