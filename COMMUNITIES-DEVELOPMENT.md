# Cricket Communities — Commons
Initial internal social and knowledge-sharing workspace, distinct from Teams channels and Connect direct messaging. Added to Office and One catalog; no subscription activation or charges. No sample posts or customer-specific communities inserted.

## Delivered
- Administrators create custom office-wide or invite-only communities with five categories (news, knowledge, ideas, recognition, interests). Private membership is explicit and same-office; nonmember administrators cannot read or moderate private content. Invited employees gain existing history; revocation blocks further requests.
- Persistent titled plain-text posts, comments, single like reaction per account, pinned posts, literal title/body search, latest 100 matching posts, explicit refresh. Post and comment retries are idempotent within the same page session.
- Report a post once per account; authorized moderators see unresolved reports, pin/unpin, hide/restore posts and comments, resolve reports. Hidden content is omitted from regular feeds and inaccessible through normal comment/reaction/report APIs. Moderation retains underlying records and audits actions. Reports are confidential to authorized community administrators, not anonymous to them. No automatic removal or disciplinary action.
- Bounds: 40 communities per office, 200 private members, 1,000 posts per community, 100 comments per post, title 120/body 4,000/comment 2,000 characters, 100 feed/report results. No destructive post deletion. No public internet access or cross-organization sharing.
- Existing Teams, Connect, announcements, tasks and customer data untouched.

## Remaining
Self-service joining/leaving, delegated moderators, editing posts, moderation appeals and retention policy, comment reports, pagination, notification delivery, attachments/Cloud linking, polls, richer knowledge articles, search across accessible communities, anti-spam and load testing, accessibility, browser/mobile/Desktop and PostgreSQL acceptance. Initial source implementation is not commercial launch approval.
