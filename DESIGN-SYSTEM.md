# Cricket Design System — Navigator foundation

Design direction: calm, compact, recognizable. A teal-and-slate base, solid surfaces, fine outlines and precise typography. Preserve personal accent colors and application-specific dark themes. Avoid copying another company's product identity.

## Implemented in this change
- Common base palette and semantic tokens in fluent.css; personal preferences remain supported.
- Cricket Navigator: available applications grouped by Workspace, Office, Operations and Administration, searchable, current-page indication, accessible focus and keyboard navigation (Alt+G, arrows, Enter, Escape).
- Explicit module entitlement confirmation: if the module service is unavailable, module-gated destinations are hidden. Backend remains the authorization boundary.
- Shared navigator added to CRM, Flow, Shift Tracker, Live Call Operations and Client Access without applying global Fluent overrides to those apps. Existing CRM/Flow theme and call controls remain intact; Connect alerts are not newly enabled on those sales screens.
- Scoped navigator CSS with light/dark/personal accent behavior, responsive and forced-colors support.
- Regression checks for module filtering, role restrictions, search and sales screen integration.

## UI contract for subsequent applications
Use consistent 4/8/12/16/24/32px spacing; semantic success/warning/danger colors; visible keyboard focus; solid panels; readable small text; real empty, error and loading states; text labels for important actions. Preserve data and user preferences. Validate every changed workflow on actual browsers and desktop before release. Do not advertise this foundation as a complete visual redesign of every app.

## Remaining release acceptance
Manual multi-browser, mobile, portrait and Electron verification; keyboard and screen-reader usability; contrast audit; common component inventory and consolidation; unify dark themes without breaking existing personal settings. Next project: Cricket Desktop.
