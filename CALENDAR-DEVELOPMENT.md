# Cricket Calendar — Schedule
Initial Calendar application within Cricket Office and One. Existing workforce schedules, CRM appointments and external calendars remain unchanged.

## Delivered
- Month and week grids, date navigation, daily agenda, category colors, visibility filters and pending invitations within the displayed period.
- Private events, explicitly invited employee meetings, and office-wide events created by administrators. Private events are not accessible to other administrators. Only the organizer can edit or cancel. Guests can accept, tentatively accept or decline. Guest roster and response list are organizer-only. Editing invited events resets all responses; removed invitees lose future access.
- Timed events stored as UTC instants, displayed in device local timezone. All-day events use date-only exclusive end dates and do not shift across timezones. Nonexistent local times rejected; ambiguous times use the browser's earlier occurrence for new input. Unchanged edited times retain original instants. Events limited to 31 days.
- Read-only due dates from Cricket Focus, scoped to assignee and gated by To-Do access. No duplication of task records.
- Revision-guarded writes, scoped reads, audit IDs, additive database schema, module gating. Up to 500 created events per organizer including cancelled, 30 guests, 62-day query range, 500 visible event results. No commercial billing changes.

## Remaining
Recurring events, reminder delivery, invitation notifications outside Calendar, external calendar sync, meeting links, availability/free-busy, conflict detection, workforce schedule overlay, custom display timezones, event deletion/retention, idempotent creation, pagination and mobile/Desktop acceptance. Calendar is an initial implementation, not a fully tested production scheduling service.
