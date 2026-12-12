# Report schema v4

Schema v4 adds evidence about what ran. It does not change the CLI threshold or
turn unanswered checks into passes.

## Existing result arrays

`findings` and `needsReview` remain the main occurrence arrays. Each occurrence
now has:

- `occurrenceId`, derived from rule, page, selector, and state after known
  generated component-ID fragments are removed;
- `state`, either `initial`, `dark`, or a declared scenario ID;
- `disposition`, initially `unreviewed`.

Changing an evidence excerpt does not change the occurrence ID. Changing the
target or rendered state does.

## Baselines and dispositions

`--baseline <report.json>` accepts a previous Praxity Check schema-v4 report.
When supplied:

- current occurrences gain `comparison: "new" | "existing"`;
- prior occurrences absent from the current report appear in
  `changes.resolved`;
- `baseline` records the prior tool version and target;
- an `accepted` or `falsePositive` disposition carries to the same occurrence
  in the same result array.

Reviewed dispositions require:

```json
{
  "disposition": "accepted",
  "review": {
    "reason": "Specific reason for the decision",
    "owner": "Named responsible person or team",
    "reviewedAt": "2026-08-29"
  }
}
```

Disposition does not change the evaluation outcome. An accepted finding remains
`failed`, stays in `findings`, and continues to affect the existing CLI exit
threshold. `resolved` means the occurrence is absent from the current run; it
does not prove a fix. It is a change between runs, not a disposition. Without a
baseline, `comparison`, `baseline`, and `changes` are absent.

## Rules and evaluations

`rules` contains the metadata used in the run. Axe entries retain axe's source
tags and ACT rule IDs. Native entries expose structured WCAG criteria when the
finding basis names them.

`evaluations` uses these outcomes:

| Outcome | Meaning |
| --- | --- |
| `failed` | The rule produced at least one finding for the page and state. |
| `cantTell` | The automated result needs a person to decide. |
| `passed` | The engine evaluated an applicable rule and found no failure. |
| `inapplicable` | The engine established that the rule had no applicable target. |
| `untested` | A named check or page audit did not run, with a reason. |

Axe supplies all four rule outcomes it can establish. Native checks currently
emit `failed` and `cantTell`. No native result appears for a quiet rule until
that implementation can distinguish a pass from inapplicability.

An `untested` entry has `type: "check"` and a check name rather than a rule ID.
This keeps execution failure separate from a standards result.

## Checks that did not run

`counts.checksNotRun` summarises named `untested` check evaluations:

```json
{
  "checks": 7,
  "pages": 2
}
```

`checks` counts distinct check, page and state combinations. A check that did
not run in two states counts twice; `pages` counts that page once. This includes
named checks outside the supported frame or shadow-root scope. Whole-page
`page-audit` entries and skipped `scenario:<id>` entries stay separate and do
not contribute to these counts. Their reasons remain in `pages` and
`evaluations`.

Each counted entry retains its check name, page, state and reason in
`evaluations`. Existing per-check notes remain available. A page whose checks
time out still has `audited: true`; that flag does not mean every check ran.
These counts do not change the finding threshold or exit code.

New reports always include `counts.checksNotRun`, with both values zero when
there are no named untested checks. This is an additive schema-v4 field, like
the optional review and feedback fields. Older v4 reports may omit it; absence
does not establish that every check ran. Both remain valid baselines.

## Checks limited to some controls

`focusIndicators`, `stateContrast` and `focusNotObscured` select at most 60
controls per page and state. When a page has more, `partialChecks` records an
entry for that check, page and state:

```json
{
  "check": "focusNotObscured",
  "page": "lesson.html",
  "state": "initial",
  "colorScheme": "light",
  "selected": 60,
  "measured": 58,
  "total": 62,
  "skipped": ["button#b60", "button#b61"],
  "reason": "This check selects at most 60 controls per page and state, and measured 58 of them. The other 2 of 62 controls were not tested."
}
```

`selected` counts the controls the check attempted. `measured` counts those it
could measure. For `stateContrast`, a control counts once if Check reached
hover or focus and could evaluate that state against the starting state. A
control that requires manual review in every reached state adds nothing to the
measured count. Its manual review requests remain in the report.

`skipped` lists a CSS selector for each control beyond the
limit, taken from the same page snapshot as `total`. `state` is `initial`,
`dark` or a declared scenario ID, and `colorScheme` is `light` or `dark`, so a
scenario checked in both colour schemes gives two distinguishable entries.

If a check measures at least one control, the limit alone does not add to
`counts.checksNotRun`. Findings describe only the controls measured. If the
check selects controls but measures none, it records an `untested` evaluation
with the reason. Any controls beyond the limit still appear in `partialChecks`.
A page with no controls produces neither entry.

Each `partialChecks` entry also appears in `feedback.coverage` with
`status: "partial"`. For a scenario, use `partialChecks` to distinguish the
two colour schemes. Whole-check evaluations count a given check only once per
page and scenario, even if neither colour scheme yielded a measurement.

New reports always include `partialChecks`. The list is empty when the limit
excluded no controls. Older v4 reports may omit the field. Its absence does
not establish that every control was checked.

## Environment and rulesets

`environment` records the Node runtime, Chromium version, viewport, and colour
scheme used by `check`. `rulesets` records the Praxity Check and axe-core
versions. Rule metadata also carries its source version. In an inference-only
import, no browser runs: `environment.browser`, `viewport` and `colorScheme` are
`null`. The Node runtime still describes the import process. Browser capture
conditions remain under each imported review's `retainedEvidence.environment`.

`scenarios` retains the validated page, state ID, and actions supplied with
`--scenarios`. A scenario that cannot run produces an `untested` evaluation.

## Migration from v3

1. Accept `schemaVersion: 4`.
2. Continue reading `findings`, `needsReview`, `counts`, `pages`, and `network`.
   Their roles have not changed.
3. Ignore unknown fields if the consumer does not need evidence coverage.
4. Use `occurrenceId` instead of message text or array position for identity.
5. Use `evaluations` when reporting pass, inapplicable, or untested coverage.
   Absence from `findings` is not a pass.
6. Treat `disposition` independently from the evaluation outcome. Existing v4
   reports without it are accepted as baselines and treated as `unreviewed`.

## Imported HTML interaction reviews

`inferenceReviews` holds validated model observations separately from the
machine `findings`, `needsReview` and `evaluations` arrays. The shared `feedback`
view groups them by category and retains `method: "inference"`, model provenance,
location and evidence references. Inference-only reports leave machine result
arrays empty and mark deterministic checks `untested` in `feedback.coverage`.
Imported observations do not affect the deterministic failure exit code.

The optional `contentSha256` identifies the private snapshot used for bundle
preparation or review import. It hashes sorted relative file paths and each
file's SHA-256, so a folder and ZIP with identical file contents share a revision.
Local assets count, including CSS and scripts. Ordinary deterministic reports
without imported reviews omit this hash and remain unbound to a content revision.

HTML review imports accept only `schemaVersion: "html-review-2"`. Prepare a new
review if an older version is rejected. Save the review as `review.json` in the
bundle folder, beside `manifest.json` and `evidence.json`. The import verifies its
content revision and retained evidence hash. Findings identify the primary candidate, its page and
rendered DOM state; executed-behavior claims must cite its recorded action traces.
Coverage lists reviewed pages and candidates, not all duplicate occurrences or
whole-page accessibility. The full schema travels in `review.schema.json`.

A review file is limited to 2 MiB and 200 findings. Retained evidence is limited
to 16 MiB. Unknown identities, unsupported domains, invented fields and stale
local assets reject the import. Hashes bind artifacts, not reviewer honesty or
current runtime state. Review questions and suggestions remain distinct from
model observations of defects, and none establishes conformance.

New HTML bundles list unexamined frames, shadow roots and untested actions
in `gaps`. For example, Check may record Escape in a dialog without testing
how it opens or where focus returns. Each entry has `page`,
`kind` and `reason`. `kind` is `same-origin-frame`, `open-shadow-root`,
`unavailable-frame`, `closed-shadow-root` or `interaction`; an `interaction` entry
also gives the component category (`surface`, such as `dialogs`) and `selector`. Frame and shadow-root entries
are grouped by page and kind, so the number of entries is not a number of
components. A gap marks missing evidence and makes coverage partial. Collection limits
or unreviewed evidence can also make coverage partial. Preparation sends no key to a component that focus cannot reach, such as a
hidden tab list or a disabled toggle, and records an `interaction` gap instead.
Frame entries give the frame's title and, for web addresses, its host and path;
`data:` and other non-web sources give only the scheme, and a malformed address
is reported as invalid. Declarative closed shadow roots, written as
`<template shadowrootmode="closed">`, cannot be detected, so they produce no
`closed-shadow-root` entry. An `html-review-2`
review still imports when its bundle predates `gaps`. Check then treats retained
components with no recorded interaction as gaps.

Version 2 adds `claim: "coverage"` for a `needs-context` question about missing
evidence. It may have no action traces and cannot represent an observed defect
or suggestion. `executed-behavior` still requires a retained trace. A coverage
question asks for a check before proposing a source change.

Exported schemas bind content and evidence hashes and constrain reference values
for small packets. Production import still verifies reference relationships,
unique lists and evidence limits, including after schema-constrained generation.

## Shared feedback fields

HTML, SCORM and PDF JSON reports include `feedback.schemaVersion: "feedback-1"`.
It groups findings, unresolved questions, suggestions and coverage using the same
fields. `domains` records accessibility or design independently of `method`.
Model observations retain their review category and `method: "inference"`.
`source`, `evidence` and each `provenance` entry are JSON Pointers relative to the
containing report; the original entries remain the evidence authority. Use
`source` to identify an entry within a report. An `id` can repeat across imported
reviews of the same evidence by different reviewers. Actions and confidence
appear only when the source supplies them.

Coverage keeps `untested` and `cantTell` outcomes. Its `purpose` distinguishes
extraction from checks and review. `status` describes retained validator evidence,
reviewed pages or a check limited to some controls, independently of any outcome.
Partial reviews list the pages reviewed. An imported HTML review is `partial` when
its retained evidence has gaps, and each gap appears as a coverage entry with
`method: "inference"` and `outcome: "untested"`. Human review remains untested until performed. HTML review imports bind
feedback to a local content snapshot and retained browser evidence. Ordinary HTML
deterministic reports lack that revision hash. PDF reviews declare their domains
and bind the exact retained bundle. Only pdf-review-4 and html-review-2 imports
are supported.

PDF reports now use schemaVersion pdf-2 and record PDFium engine identity.
The shared feedback-1 envelope stays the same. Historical pdf-1 reports remain
valid comparison inputs. See [PDF report v2](pdf-report-v1.md).

## Component provenance

HTML reports add optional `environment.components`; PDF reports add optional
`components`. These are compatible extensions of HTML v4 and PDF pdf-2. Older
reports remain readable. Each entry records `id`, `version`, `path`, `source`
(`setup`, `explicit`, `system`, or null when missing), `usable`, `pinned` and
`inventory` (`intact`, `damaged`, `absent`, or `unmanaged`). An unknown observed
version is null. Missing components retain not-run coverage and a setup command;
they never establish a clean result. Only components used or required for the
selected operation appear in its report.
