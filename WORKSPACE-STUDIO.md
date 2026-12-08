# Workspace Studio and Organization Studio
Initial combined customization pass. Previous Spotlight/Notification Center CI passed.

## Workspace Studio
- Three independent saved profiles (Daily work, Focus, Operations), each with four reorderable sections: activity overview, tasks, reminders, and quick access. Drag handles and keyboard-accessible arrow buttons; show/hide and profile reset. Explicit save, separate personal revision counter. Profile selection persisted per office and employee. Existing pinned apps, density and legacy dashboard layout remain unchanged.
- Quick access combines existing personal pins with entitled organization recommendations. Task widget disappears if Focus is not entitled. All sections use existing live personal data; no new sharing or team-wide data access. Responsive two-column section grid, not freeform positioning or resizing.
## Organization Studio
- Office admins configure a display nickname, text monogram, welcome message, one of five curated accessible accent palettes, default profile and up to eight recommended destinations. Live local preview before saving. Office-scoped settings, optimistic revision check and audit. Blank name falls back to office name. No external logo URLs, executable content, legal name or billing changes.
- Organization default profile applies only to employees without a saved personal layout. Recommendations filtered against current application access for each employee, never grant entitlements. Existing module settings managed separately. Appearance applies to new Workspace home and Navigator accents, not all legacy application interiors or sign-in pages. Reload to see changes.
- Separate additive tables; no existing preferences overwritten. No payment activation, new hosting service, or production account changes.
## Verification / outstanding
SQLite and PostgreSQL regression coverage for personal layout independence, defaults, tenant isolation, admin-only updates, revision conflicts and module filtering. Manual browser/drag and Desktop acceptance remain outstanding. Uploaded logos, freeform resizable dashboard canvas, additional user-named profiles, full app theme synchronization, role-based template assignment and live propagation are future work. Test account provisioning still outstanding.

Compatibility fix: the new layout endpoint is `/api/workspace/studio-layout`, leaving `/api/workspace/layout` exclusively for the original dashboard. The previous CI identified this route collision; PostgreSQL and backup restore had passed. The original employee-desk test is retained unchanged.
