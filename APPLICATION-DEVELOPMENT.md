# Cricket application development backlog

This is a product-quality roadmap, not a certification of current readiness. Based on source review, public product descriptions and prior production evidence. Verify every gap before implementing; some enhancements may already exist partially. Preserve existing customer data, entitlements and integrations. The marketing suites are proposed, not active licenses.

## P0 — shared platform and core sales
| Order | Product | Release-critical work | Enhancements after stable |
|---|---|---|---|
| 1 | Desktop / shell | shared navigation, consistent design tokens, state persistence, reconnect/recovery, Windows/macOS signed builds, secure update and rollback, browser fallback, panel layout and performance | command palette, multi-window, workspace presets, notification center |
| 2 | CRM | neutral multi-tenant product (remove Clover-only defaults), contacts/companies/deals, import mapping and dedupe, reliable edits and audit history, pipeline, search/filters, roles, CSV/XLSX exports | custom fields, saved views, templates, authorized email integration, automations |
| 3 | Flow | provider-confirmed state machine, atomic reservation and expiry, session attribution, duplicate webhook tests, DNC/opt-outs, configurable lawful campaign cadence and local calling hours, inbound match, reconcile failed calls | callbacks, approved playbooks, wrap-up presets, provider adapter, supervisor queue health |
| 4 | Platform Console | server-side suite/seat entitlements, legacy migration, invites and individual identities, admin MFA and recovery, tenant isolation, module dependencies, billing states and audit | delegated admins, SSO, usage dashboards, self-service provisioning |

## P1 — Operations release
| Order | Product | Release-critical work | Enhancements after stable |
|---|---|---|---|
| 5 | Workforce | unify named shifts and workforce records, individual identity, schedules, breaks, corrections and approval, timezone handling, export and supervisor access | availability, leave, schedule templates, adherence; forecasting later |
| 6 | Analytics | common verified event source, definitions, filters, drill-down, accurate denominators and timezone, missing-data indicators, permission-safe exports | saved dashboards, targets, scheduled reports, comparisons |
| 7 | Workflows | no-code branching builder, typed fields, validation, versioned draft/publish, test mode, case persistence, ownership, search and revision history | reusable templates, rules, approvals, timers, authorized webhooks |
| 8 | Quality | scorecard builder/versioning, assigned review queue, evidence links, grading, coaching, appeal/review log and role isolation | sampling, calibration, coaching plans, trends; consent-gated recording integrations |
| 9 | Client Portal | campaign-scoped identity, expiring/revocable access, publish preview, redaction, clear reporting, mobile usability, exports and audit | custom branding, report scheduling, approval requests |

## P2 — Office release (Cloud foundation can proceed in parallel)
| Order | Product | Release-critical work | Enhancements after stable |
|---|---|---|---|
| 10 | Lists | persistent workbook model, tabs, virtualized grid, keyboard/copy/paste, formula engine, undo/redo, sort/filter, XLSX/CSV compatibility and safe imports, permissions, revision recovery | real-time co-editing, charts, pivot tables, conditional formats, CRM mapping |
| 11 | Cloud | private object storage, tenant-scoped metadata and permissions, upload/download, quotas, folders, secure previews, scanning, versioning and restore, deletion/export | expiring share links, shared drives, file locking, desktop sync later |
| 12 | Teams | unify Team Hub and Connect identity, channels, threaded discussions, mentions, search, permissions, attachments via Cloud | pinned resources, task tabs, announcements and read receipts |
| 13 | Connect | persistent direct messages, delivery/reconnect, microphone/camera controls, TURN for difficult networks, call recovery and notifications | group calls, meeting rooms, device selection, availability |
| 14 | To-Do | personal/shared lists, assignee, due date, status, priority, reminders, recurrence, permissions, persistence | Kanban, subtasks, CRM follow-up and workflow task links |
| 15 | Calendar | timezone-aware events, shared calendars, invites, recurring events, reminders, availability | scheduling links, external calendar sync, shift and task overlays |

## P3 — expansion
| Order | Product | Release-critical work | Enhancements after stable |
|---|---|---|---|
| 16 | Communities | membership and moderation, topic posts/comments, visibility controls, reporting and search | polls, knowledge collections, onboarding spaces |
| 17 | Cricket One | cross-suite permissions and data links, shared search/notifications, mixed-seat tests, combined onboarding and billing | integrations marketplace and cross-app automation |

## Universal definition of done
- Complete a real task with new user accounts, persist changes across refresh/restart, recover after network interruption, and demonstrate no silent data loss.
- Verify tenant/role/seat access on backend, UI and exports, including negative tests; audit privileged actions.
- Test keyboard access, visible focus, text contrast, reduced motion, empty/error/loading states, responsive layouts and actual desktop builds.
- Document supported limits, run performance/load tests for agreed pilot capacity, fix launch-blocking bugs, and pass automated plus manual regression checks.
- No public claims of readiness or unbounded capacity without evidence. No unfinished product sold as a paid entitlement. Use fictional data in public demos.
- External pilot feedback and written acceptance; issue triage, monitoring, recovery and support documentation.

## Execution sequence
1. Shared shell and licensing foundation; CRM/Flow stability in parallel.
2. Workforce, Analytics, Workflows, Quality and Client Portal; pilot Operations with Clover then external teams.
3. Cloud storage foundation and Lists; Teams/Connect, To-Do, Calendar.
4. Office pilot, then Cricket One after both suites and mixed-seat access pass acceptance; Communities later.

Keep the existing app and database intact while changes are introduced behind safe migrations or feature flags. No production code changes are authorized by this roadmap alone.
