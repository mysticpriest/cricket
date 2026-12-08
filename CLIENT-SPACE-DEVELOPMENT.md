# Cricket Client Space — campaign portal foundation

Independent of every customer. Existing campaign-scoped access codes and hashed session credentials remain in place. No customer records or credentials are deleted.

## Delivered
- Campaign-specific display title, welcome message, four accessible preset themes. No hardcoded client names or external client links.
- Administrator-managed section visibility with revision checks and audit. Performance metrics (including target), published appointment details and updates are removed server-side when disabled. Performance totals can still include aggregate published booking counts when the appointment detail section is hidden.
- Client date filters and CSV download of current visible daily metrics. Export rechecks the current grant and visibility. Appointment and update lists retain existing limits and are not date-filtered. Reporting is staff-recorded, not independent verification.
- Private client request history scoped to organization, campaign AND grant. Admin inbox scoped to organization/campaign. Plain text only; one response and resolution per request. Idempotent retries within an active page session; limit ten new requests per grant per rolling 24 hours. Client sees latest 100 requests; admin sees up to 200, open first. Revocation/expiry disables client access. Disabling requests blocks client reads/writes; administrators retain inbox history.
- Responsive portal and accessible controls. Existing administrator-only access code issuance/revocation and published appointment/update controls preserved.

## Release gates
Browser/mobile and desktop testing, HTTP session/CSRF and access-code revocation acceptance testing, PostgreSQL startup and concurrency verification, report publication/redaction review, customer retention/export/deletion policies. Existing default visibility remains enabled for compatibility; administrators should review before sharing. Access codes are bearer credentials, not individually verified client identities or MFA. Branding is campaign-level preset colors/text, not uploaded logos or custom domains. Secure documents, multi-message threads, inbox pagination, request notifications, named client accounts, granular report permissions and scheduled reports are future work. No payment or external customer data changes.
