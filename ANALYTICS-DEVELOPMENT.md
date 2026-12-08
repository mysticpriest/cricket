# Cricket Analytics — Insights

Centralized reporting for independent organizations. No synthetic activity or customer-specific logic. New Insights endpoint requires Analytics plus each source entitlement and existing role permissions. Admins see their own organization; other employees see only their own account. Existing case documentation report retains its separate office-wide scope.

Metrics: unique verified *logged* outbound provider calls by completion time, provider-marked answered calls, all documented CRM activities by creation time, non-deleted case records, quality evaluations, and original Workforce time by status. Verified calls overlap documented CRM activity; cases may overlap both and are not verified calls. Missing source is not zero. Quality is limited to admin/QC; non-admin reviewer sees their own reviews. Workforce uses attendance rather than CRM call-attribution shifts. No raw notes, contact details, or call recordings are included.

UTC ranges 1–31 days, comparison with immediately preceding period using equal elapsed time (partial today is clipped). Source availability, individual employee filter, count trends, per-day detail, employee table, metric definitions and CSV export. CSV formula injection protection for text. Attendance time reported in milliseconds in CSV, hours in UI. Original attendance excludes approved corrections; not payroll. Count trends are not time trends. CSV exports the displayed snapshot and is not a fresh server query.

Fix prior Workforce regression: correction ID must be scoped outside transaction to return successful response after commit.

Remaining: campaign-specific and department filters, configurable KPI targets, dashboard layouts, PDF/scheduled reports, full cross-source reconciliation, unlogged provider call reporting, large-data query profiling, accessibility/browser/Desktop acceptance. Do not certify commercial readiness until these pass. No production data changes or schema migrations in this pass.
