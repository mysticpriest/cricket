# Cricket Workflow Studio — publication lifecycle
Phase 2 Operations refinement, slice 03. Payment integration remains deferred.

## Delivered
- Separate saved draft and live definition. Draft saves do not change the published route, its version or employees' in-progress routes. Admin-only editor revisions protect all draft, publish, withdraw and restore operations against stale changes.
- Published definitions are stored as immutable snapshots with version, title, description, steps, timestamp and publisher ID. Existing published definitions are imported once with unknown publisher and last saved timestamp; older definitions overwritten before this update cannot be reconstructed. The current version is never overwritten in history. History shows counts of recorded executions tied to recoverable versions (including records whose cases may have subsequently been deleted).
- Restore any recorded publication into a validated draft; explicit publish creates a new version. Unpublish preserves the saved draft and prior publication history. Version numbers can skip when a route is withdrawn. A maximum of 200 recoverable publications per workflow is enforced. No automatic deletion of historical definitions.
- Agent lists, global search and runner read only live routes. Admin runner explicitly requests the published projection; editor receives drafts. Completion validates current live version inside the case-write transaction; stale runs must be restarted after publication/withdrawal. Compatibility for original linear v1 submissions without version remains.
- Existing case entries, workflow execution links, and QC data are unchanged. Additive database tables initialized at deployment. New admin-only history and restore endpoints inherit the workflow module gate.
- Corrected previous Workforce test: a newly created historical-slug organization must not inherit legacy behavior; explicit synthetic compatibility policy tests grandfathered session behavior.

## Outstanding
Graphical canvas, template catalog, department and employee assignment, approval workflow, execution detail UI, permission gates spanning case management and QC, idempotent completion requests, draft autosave and browser/desktop validation. Version 1 legacy clients without version still accepted for linear routes. Older overwritten publications are unavailable; no invented backfill. No CRM side effects or payment activation. 
