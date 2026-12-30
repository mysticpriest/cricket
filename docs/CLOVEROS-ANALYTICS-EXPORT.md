# Cricket → CloverOS analytics (version 1)

Cricket and CloverOS remain independent: an office admin downloads a JSON snapshot from the CRM dashboard (Export to CloverOS) and uploads it into CloverOS. No shared database, API key, polling, employee passwords, or direct network connection is needed. The export is read-only and contains no individual prospects, contact details, notes, call recordings, or raw call history. It does contain employee display names and client/campaign names; treat the file as confidential business data.

## Wire contract

UTF-8 JSON object. Admin-only `GET /api/crm/exports/cloveros?from=YYYY-MM-DD&to=YYYY-MM-DD`; dates inclusive in UTC, 1–31 days, no future end date or extra filters. Complete office scope. An overlarge export returns an error (split the date range). The filename is `cricket-cloveros-FROM-to-TO.json`.

| Field | Type / value |
| --- | --- |
| `schema` | `cricket.cloveros.analytics` |
| `schema_version` | integer `1` |
| `source` | `cricket` |
| `source_office_id` | string; scope to the specific Cricket deployment and CloverOS workspace |
| `exported_at` | ISO 8601 UTC timestamp |
| `range` | `{from, to, timezone: "UTC", inclusive: true}` |
| `coverage` | `{full_office: true, activity: "documented_activity_including_archived_rollups", employee_mode: "legacy" \| "account" \| "disabled", shift_data_available: boolean, shift_data: "closed_only", current_day_provisional: boolean}` |
| `clients` | `[{id: string, name: string}]` |
| `campaigns` | `[{id: string, client_id: string \| null, name: string, monthly_target: integer \| null, active: boolean}]` |
| `employees` | `[{id: string, name: string, kind: "work_as" \| "account" \| "unassigned"}]` |
| `activity_daily` | `[{day: YYYY-MM-DD, employee_id: string, campaign_id: string \| null, metrics: Metrics}]` |
| `shift_daily` | `[{day: YYYY-MM-DD, employee_id: string, closed_shifts_started: integer, closed_shift_seconds: integer}]` |
| `totals` | Metrics (sum of every `activity_daily.metrics` field; not another fact row) |

`Metrics`: all keys always present; all nonnegative safe integers:

- `events`, `outbound_calls`, `inbound_calls`, `connected_calls`, `call_seconds`, `timed_calls`
- `email_attempts`, `email_bounces`, `emails_sent`, `email_replies`, `message_attempts`, `message_delivery_failures`, `messages_sent`, `message_replies`
- `qualified_outcomes`, `meeting_outcomes`, `opt_outs`, `conversations`, `positive_calls`, `call_meetings`, `callbacks`, `voicemails`, `verified_outbound_calls`

Metric meanings match Cricket CRM reports, including preserved numeric archives. `connected_calls` is outbound calls with a connected disposition (Conversation, Qualified, Meeting booked, Not interested, Do not contact, Callback requested, Gatekeeper, Hang-up). `conversations` is the narrower outbound set Conversation, Qualified, Meeting booked, Not interested, Callback requested. `positive_calls` = outbound Qualified or Meeting booked. `call_meetings` = outbound calls with Meeting booked; `meeting_outcomes` = all channels' Meeting booked outcomes, **not** unique or completed scheduled meetings; do not add the two. `verified_outbound_calls` = subset of outbound documented calls with Quo source. Do not add it to `outbound_calls`. `call_seconds` = documented inbound/outbound call duration, not guaranteed talk time; `timed_calls` = calls with positive durations. Rates should divide the summed numerator by summed denominator, and show unavailable when denominator is zero. No financial data or CRM prospects are exported.

IDs are source IDs, not CloverOS primary keys. Legacy Work as employee keys are `work-as:<name>`, individual-account keys are `account:<id>`; named mode can include `unassigned` (keep visibly separate). Employee mode reflects current configuration. Map identities explicitly rather than automatically joining by name. Historical missing campaigns have `client_id: null`, `monthly_target: null`; null campaign means unassigned. Client/campaign metadata and targets are current, not historical. Missing dimension mappings must not silently attribute results.

Activity rows are sparse; uniqueness key is `(day, employee_id, campaign_id)` with null as its own bucket. Shift rows are sparse; uniqueness key `(day, employee_id)`. Only closed shifts are counted: starts on UTC start day, duration is split at UTC midnight. Open shifts are excluded. `shift_data_available: false` means untracked, not zero. Current UTC day may change (`current_day_provisional`); re-export it after the shift closes. No unique lead counts; totals are additive. A range is complete for the numeric data currently retained by Cricket, not a guarantee that older deleted history existed.

## Import behavior

- Authenticate the CloverOS workspace administrator and bind the import to an explicitly selected Cricket installation/office. Reject other office IDs after binding. Use server-side validation of schema/version, range, types, IDs, references, uniqueness, totals, file size and row limits. No unknown-field execution or HTML rendering. Preview totals, date range, source, unmapped identities, and conflicts before confirming.
- Store normalized imported aggregate facts separately from manually entered / HubSpot / other source data. Keep ID mappings per workspace/source office, using external IDs and explicit admin-confirmed mapping for existing employee, client and campaign records. Do not create duplicate employees or clients from similar names. Keep unmapped facts visible but unattributed until mapped.
- Treat snapshot as authoritative **replacement of all imported Cricket facts for each date in range**, not increments. Delete previously imported facts for dates that are now empty and replace the rest in one database transaction. Store export time per date even when empty; reject stale/older overlapping imports (same file can be no-op). Do not overwrite non-Cricket facts or other dates/offices. Validate totals from facts, never import totals as extra activity. Keep provenance, last imported time, and import summary; no requirement to store uploaded raw JSON.
- Show metrics in dashboards grouped by day, employee and client/campaign; calculate conversion rates from counts. Keep `unassigned` and unknown/disabled shift data distinct. Import must not change revenue, salaries, expenses, actual appointments or targets without explicit business mapping; the campaign target is source metadata only. Show UTC date range, provisional data warning and the last imported time. Give explanatory validation errors and test reimports, overlapping ranges, zero-row dates, archived rollups, missing references, tenant isolation and rollback.
