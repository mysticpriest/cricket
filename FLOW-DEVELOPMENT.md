# Cricket Flow — organization policy foundation

Cricket is independent of every customer. The generic Flow workspace no longer embeds customer-specific booking or script links. Each organization can enter its own optional HTTPS resources, which are absent by default. No existing lead, activity, shift or integration data is deleted.

## Delivered
- Organization-scoped, administrator-managed calling policy, with optimistic revision checks and audit.
- Lifetime attempts 1–6, daily UTC cap 1–2, same-day gap 3–23 hours, UTC calendar retry interval 2–30 days. Defaults preserve previous cadence. No configuration can relax the original maximums.
- Optional operational calling window using a configured IANA time zone. New reservation requests outside it are rejected server-side; existing calls can be documented. This is not recipient-local time or legal compliance verification, and external dialing is outside this control.
- Queue uses the same policy as the reservation guard; dynamic limits displayed in Flow. Phone-level opt-outs and verified call accounting remain unchanged; opt-outs take priority over an existing reservation.
- Tenant-specific script and booking URLs, validated HTTPS only, with no embedded credentials. No automatic booking or call is created.

## Release gates
- Test in actual browser/Desktop and with authorized provider lines, including configuration changes during an active session, time zone boundaries, duplicate calls, queue performance and reconciliation. Existing prepared external calls may outlive a newly configured restriction.
- Remaining legacy shift eligibility and named roster are customer-specific; generalize to explicit organization settings during Workforce before enabling smart sessions broadly. Do not simply enable shared credentials or named shifts for all customers. Quo remains the supported provider; other adapters, recipient-local calling rules, weekdays, and campaign-specific overrides remain outstanding.
