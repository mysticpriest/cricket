# Cricket Teams — department collaboration
Initial team/channel workspace within existing Team Hub entitlement. No customer-specific defaults or synthetic messages. Existing office announcements and colleague messages remain available; Cricket Connect remains the separate direct communication application.

## Delivered
- Office administrators can create office-wide or invite-only private teams, each with a General channel, and additional named channels. Channel visibility is inherited from the team. Private team membership is explicit; even nonmember administrators cannot read or manage private team content through these APIs.
- Private team member management by member administrators; same-office accounts only, creator membership retained. Invitations grant access to prior history. Revocation denies subsequent API reads and writes; previously copied messages cannot be retrieved.
- Persistent top-level discussions and single-level threaded replies; channel-scoped literal search across discussions/replies; latest 100 results; reply counts; idempotent message retries. Plain text display, no executable markup. 15-second visible-page polling with last-confirmed status, and explicit refresh.
- 40 teams per office, 30 channels per team, 200 private members per team, 10,000 posts per channel, 99 replies per thread, 2,000 characters per message. No unlimited storage claims. Search is limited to the selected channel; older matching posts can be found via search. No hard deletion or automatic retention.
- Existing office-wide announcements, notifications for those announcements and historical colleague message interface preserved; no duplication or migration of prior messages. New channel messages do not currently generate notifications.

## Remaining
Individual private channels within an office-wide team, delegated team owners, team/channel editing and archive, message edit/delete/moderation, unread markers, @mentions and permission-safe notifications, Cloud file links and attachments, Connect integration, pagination and retention/export policy. Live browser/Desktop and concurrent session acceptance, PostgreSQL migration/load verification, accessibility and incident response before commercial launch. No customer data modified; additive tables only.
