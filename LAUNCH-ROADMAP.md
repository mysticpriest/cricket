# Cricket launch roadmap

Status: proposed suite structure, not an active licensing change. Prioritize an Operations pilot before Office or One general availability. Keep existing customer entitlements intact.

## P0 — before accepting paying pilot customers
- [ ] Freeze launch scope and explicit feature availability (Operations CRM, Flow, Workflows, shifts, QA, analytics, portal); verify each promised feature end to end.
- [ ] Define Office, Operations, One and Enterprise entitlements; introduce server-enforced seat licensing, mixed-seat organizations, upgrade/downgrade, seat limits and safe migration of existing plans.
- [ ] Confirm legal business identity, launch jurisdictions, pricing, taxes, currency, invoicing, refund terms, privacy/DPA, subprocessors, calling and employee monitoring rules with qualified advisers.
- [ ] Test payment lifecycle: confirmed manual transfer or approved card provider, signed idempotent webhook, renewals, failures, cancellation, refunds and reconciliation; never charge from an unverified event.
- [ ] Production security review: tenant isolation and role matrix, session revocation, password reset, admin MFA, secrets rotation, request limits, logs and data access/deletion; remediate critical findings.
- [ ] Upgrade production hosting as necessary; health checks, uptime/error alerts, capacity tests, backup retention and verified restore to an isolated branch; documented rollback.
- [ ] Test multi-agent dialing, opt-outs, provider permissions and limits, cooldowns, duplicate webhooks, incoming matches, shift attribution and offline recovery. Separate telephony costs.
- [ ] Verify self-service or manual onboarding, invite flow, workspace setup, customer support, offboarding and exports with no production data loss.

## P1 — controlled launch
- [ ] Run Clover and 2–3 consenting external pilot organizations with agreed acceptance criteria; track bugs, usage and support load.
- [ ] Signed Windows/macOS installers, update and rollback, clean-install smoke tests; or clearly designate browser-only launch.
- [ ] Real screenshots using fictional data; suite-specific website navigation, plan comparison, lead intake and onboarding messaging aligned with actual licensing.
- [ ] Document product guides, support routes, incident response and internal operating runbook; test desktop and browser accessibility.
- [ ] Measure pricing and unit economics including provider, storage, hosting, support, tax and fees; avoid unlimited external usage.

## P2 — Office and One release gates
- [ ] Lists: import/export fidelity, formulas, persistence, collaboration, access controls, large-file limits and recovery.
- [ ] Cloud: object storage, folder ACLs, upload quotas, scanning, backups, secure downloads and deletion.
- [ ] To-Do and Communities: persistence, permissions, team sharing and notifications; verify Teams and Connect reliability including network/firewall cases.
- [ ] Calendar only after scope and availability are established; never imply an existing product before it is ready.
- [ ] Test cross-suite access and data integration, mixed seats, tenant isolation, billing transitions and enterprise capacity before general availability.

## Go/no-go
No paid launch while critical security, payment, recovery or data isolation issues remain. All advertised functions must be tested and accurately disclosed. Pilot-only features are labeled accordingly. No new suite is an active subscription until licensing and pricing are approved and enforced.
