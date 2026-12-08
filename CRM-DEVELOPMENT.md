# Cricket CRM — relationship management foundation

Cricket is an independent product. Customer-specific names do not belong in the CRM product title or catalog. Keep the historical database/module identifiers for compatibility; do not rename or drop existing records. The generic Contacts directory is available to every appropriately entitled CRM office. The CRM no longer hides appointments or publication views merely because an optional call playbook endpoint responds.

## Delivered
- Server-filtered directory, 50 records per page, deterministic sorting and whole-workspace match counts. Search company/contact/email/phone/industry/region/tags/campaign/title; filter by stage, owner, campaign and DNC flag.
- Private server-persisted saved views (up to 30 per employee); scoped by organization and user.
- Administrator-only bulk owner changes, page selection, transaction, stale-record checks and audit; no campaign reassignment, DNC override, fabricated outreach or calls.
- Existing prospect editor, call activity, imports and pipeline retained. The original prospect and pipeline views still use their explicitly labeled recent 1,000-record subset.

## Remaining gates
Dedicated company/contact relationship model, custom properties, configurable pipeline stages and automation; replace customer-specific calling/session gates with explicit tenant configuration in subsequent Flow/Workforce passes. Review hardcoded customer-specific external resources before enabling those capabilities for other tenants. Run browser/desktop acceptance, database migration and large-dataset performance tests; do not claim production readiness from this pass alone.
