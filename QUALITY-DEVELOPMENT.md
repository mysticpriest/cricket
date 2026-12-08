# Cricket Quality — Scorecard Studio
A general-purpose quality evaluation system, independent of customer identity. One current scorecard per organization, administrator-managed. Existing evaluations retain their original scores and records.

## Delivered
- 1–20 criteria, configurable labels, integer weights (1–100), N/A policy, critical failure flag, minimum approval threshold.
- Weighted score = rounded earned points / applicable points × 100. N/A excluded only where permitted; critical criteria cannot be N/A. At least one applicable criterion. Critical failure requires flagged; below approval threshold requires coaching or flagged. Reviewers may choose a stricter outcome. Legacy default remains equal weights, no threshold and no critical flags.
- Browser preview uses same engine as backend; server enforces decisions and exact criterion set. Scorecard revisions protect concurrent edits and stale reviews. Revision zero accepts legacy clients without revision. New evaluations retain immutable definition/result snapshots in additive tables; old reviews have no reconstructed snapshot.
- Existing case review status, audit, feedback notification, QC reporting and workflow integration retained. Review save checks live case inside transaction. No review records deleted, no old scores recalculated.
- Admin scorecard editor, read-only current standard for reviewers, historical criterion detail.

## Remaining
Multiple simultaneous scorecard templates, assignment queues, reviewer calibration, employee acknowledgment/appeal, structured coaching sessions, per-template analytics and criteria-specific reports. Existing aggregate averages mix historical scorecard versions and are not strictly comparable across changed standards. No payroll or disciplinary automation. Browser/Desktop acceptance, accessibility, PostgreSQL startup/transaction verification and full review lifecycle tests before commercial release. Use fictional evaluation data until approved.
