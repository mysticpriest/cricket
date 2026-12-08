# Cricket Workforce — attendance and scheduling foundation

Independent of customer identity and telephony. The Workforce workspace uses the existing account-based attendance clock and immutable status events. No new competing attendance ledger or synthetic hours. Existing CRM named shifts remain distinct call-attribution records; never sum them with attendance.

## Implemented
- Attendance clock (start/resume work, break, meeting, system issues, end shift) and elapsed time.
- Date range overview (1–31 UTC days), tenant and role scoped; event-derived working, break, meeting, system issues, unknown and elapsed durations. Unknown periods are explicit. Original events are clipped to selected interval; open shifts stop at server time. Reporting excludes future elapsed time.
- Admin roster and current attendance (15-second visible-page refresh, last-confirmed timestamp), date-filtered schedules, employee list independent of Team Hub entitlement.
- Overlapping schedule prevention, serialized shift changes and duplicate pending correction protection.
- Existing schedule notifications and corrections retained; correction review does not rewrite original timestamps. Existing CSV export remains recent original clock records, not selected-range payroll.

## Remaining
- Generalize legacy CRM named-shift eligibility, session binding and roster using explicit tenant configuration, individual employee identities and verified provider tests; do not enable shared login identity for all tenants. New general Workforce has no customer-specific names or restrictions.
- Approved correction reconciliation, selected-range export, recurring shifts, leave/availability, local timezone scheduling with DST ambiguity handling, payroll integrations and live desktop acceptance. Original recorded attendance is not certified payroll.
- Browser verification, larger data performance, PostgreSQL migration/transaction tests and permissions review. No existing customer data modified.
