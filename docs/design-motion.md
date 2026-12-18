# Cricket Design & Motion System

Motion is progressive enhancement, not a new feature dependency. The server
injects versioned local CSS/JS into authenticated root HTML, including desktop
pages. Existing theme colors, role gates, calling controls, spreadsheet keyboard
behavior, API semantics and storage remain authoritative. No persistent user state,
remote assets, new requests, animation dependencies, or background polling were added.

## Timing
- Feedback: 100 ms; toggles: 150 ms; menu entrance: 250 ms at scale .95.
- Exit: 120 ms, inert immediately. Native dialogs keep native close behavior.
- Inline panel expansion: 300 ms. Movement uses ease-in-out; ordinary controls
  do not bounce. Row stagger: 25 ms, first seven visible results only, once per view.
- Reduced-motion disables motion; keyboard, touch, forced colors and native
  semantics remain available. Do not animate calling status or latency artificially.

## Implementation map (38 principles)

| # | Principle | Implementation / intended scope |
|---|---|---|
| 1 | Pulse to confirm | Cloud, To-Do, Lists and recognized CRM success states; only after confirmed response |
| 2 | Expand same element | Lists analysis panel, search controls, existing dialogs and Navigator |
| 3 | Crossfade with blur | Sign-in and office-key visibility toggle |
| 4 | Rubber band past edge | Navigator overscroll edge cue, passive and rate-limited |
| 5 | Stage focus | Navigator search on open; native dialogs; form errors focus the relevant field |
| 6 | Fitts | Stable primary hitboxes, 40px actions / 44px on coarse pointers; compact grids preserved |
| 7 | Hick | Existing grouped/pinned/searchable Navigator; Cloud destructive controls separated |
| 8 | Doherty | Immediate local press/selection feedback; real busy states and no arbitrary navigation delay |
| 9 | Toggle squash | Checkboxes/radios and selected press feedback |
| 10 | Hold to confirm | Cloud permanent deletion; one-second pointer hold or explicit typed confirmation; Escape/release cancels |
| 11 | Magnetic buttons | Small inner arrow movement on login/office primary actions, hitbox never moves |
| 12 | Tab pill glide | To-Do list/board segmented control, selected state remains semantic |
| 13 | Skeleton handoffs | Initial Cloud, Lists, To-Do fetch; no replacement of loaded data, error cleanup |
| 14 | Button to progress | Login and office-key buttons retain width, indeterminate progress while aria-busy |
| 15 | Origin-aware menus | Navigator and native dialog entrances anchor to trigger |
| 16 | Search expand | Cloud/To-Do responsive search field, other toolbar inputs where flex allows |
| 17 | Velocity tilt | Decorative sign-in support visual only, bounded on pointer movement |
| 18 | Liquid heart | Cloud favorites, after successful update, no repeating motion |
| 19 | Main button same spot | Existing action ordering and stable submit size; no layout shifts during busy state |
| 20 | Labels above inputs | Existing labeled form fields, visible search labels in Cloud/To-Do/Lists |
| 21 | Errors explain the fix | Auth/office validation and connectivity; existing API error messages preserved |
| 22 | Preserve scroll | Cloud, To-Do, Lists library and CRM lead/list rerenders; nested CRM table scroll retained |
| 23 | Show progress | Real multi-file upload counter and existing task/workbook progress |
| 24 | Selected states | Semantics retained; selected workbook and favorites marked with aria-pressed |
| 25 | Separate destructive actions | Cloud recycle/delete area with explicit confirmation |
| 26 | Empty states teach | Cloud, To-Do, Lists and CRM prospects distinguish search filters from empty workspaces |
| 27 | Explain disabled buttons | Cloud, task creation and assignment, workbook Save, CRM queue |
| 28 | Readable lines | Scoped supporting copy limited to 68ch; dense data unconstrained |
| 29 | Stagger rows | Cloud, To-Do, Lists library and CRM leads/lists |
| 30 | Dropdown 250ms | Navigator and public mega menu |
| 31 | Short exits | Navigator explicit 120ms inert exit; native dialog and public menu close immediately |
| 32 | Popovers at .95 | Navigator, native dialogs, public mega menu |
| 33 | Squash/stretch | Tap feedback, checkbox/radio, favorite confirmation |
| 34 | Anticipation | Brief visual press and heart preparation before confirmation |
| 35 | Follow-through | Single eased heart return and menu movement; no repeated overshoot |
| 36 | Arcs | Small two-axis favorite confirmation movement only |
| 37 | Ease in-out | Search, pill gliding, expressive favorite movement |
| 38 | No everyday bounce | Standard controls use non-overshooting easing |

## Verification
The Node tests cover time constants, rapid reversals, reduced motion, bounded list
stagger, skeleton and busy cleanup, scroll replacement, confirmation guards and
asset injection. Actual browser and Electron acceptance, particularly first-time
login, real uploads and live calling, should be performed on test accounts/data
before expanding expressive motion to new critical controls.


## Workspace expansion (v2)
- Workspace Home: bounded dashboard skeletons, local directory filtering without
  rebuilding the dashboard/navigation, accessible counts, visible search labels,
  larger favorite controls, and confirmation feedback only after preferences save.
- Teams: compare actual visible message and channel data before replacing nodes.
  Preserve scroll and focus within the same discussion, skip needless announcements
  during unchanged background polling, show loading and post-submit progress.
- Calendar: a stable month/week view control, today and selection cues, keyboard
  focus across day changes, pending/unavailable agenda states, and distinct event
  cancellation actions. Event recurrence, permission checks and APIs are unchanged.
- Communities: a confirmed-only liquid heart reaction, bounded list entrances, a
  loading handoff and improved empty states. Moderation and membership APIs remain
  unchanged.
- No new image downloads, database calls, background intervals, or dependencies.
  Reuse the existing workspace illustration and local iconography.
