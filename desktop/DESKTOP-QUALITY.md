# Cricket Desktop 0.11.0 — Workspace Studio

## Implemented
- Cricket/Pearl palettes, compact three-row native toolbar, grouped panel tools and Workspace Studio. Existing palettes and per-employee layouts are preserved.
- Fixed same-origin navigation destinations for home, CRM, Flow, shifts and additional existing apps; role and confirmed module filtering are navigation conveniences only, and server module checks remain authoritative. Unconfirmed access is hidden until refreshed. No arbitrary URL input or new remote IPC capabilities.
- Per-panel page loading, loaded, failure, offline and renderer-stop indicators; not an indication of login, call or network readiness. Explicit reload or browser recovery only. No automatic restart or redial.
- Confirmation before Quo login/reload, and navigation/reload guards during call handoff or layout editing. No claim that the desktop can detect every active provider call.
- Window placement restoration, clamped to available monitor work area, stored separately from employee layouts. Existing shared login, Quo partitions, secrets and call logic remain untouched.

## Visual refresh (development)
- Studio is now the default for new profiles and uses a white/light-gray shell, crisp borders and blue accent. Existing saved themes are unchanged. Select Studio in Workspace Studio to apply it; native controls and calling workflows remain the same.

## Launcher improvements (development)
- The native app menu groups confirmed Workspace-pinned apps, up to five recently visited apps in the current authenticated employee session, and other authorized applications. It stores no document IDs, record data or full URLs. Recent history is cleared on account change; unauthorized destinations are filtered again in the main process. Pins are read from the existing server preference, not a separate local setting.
- This is a single-view navigation improvement, not independent live tabs or simultaneous app windows. Quo and BBB remain unchanged. The native client still requires manual acceptance testing.

## Release acceptance still required
- Run npm test in desktop, build and test on Windows/macOS, verify each toolbar control, actual multi-monitor and portrait geometry, offline and crash recovery, and real authorized call handoff. Confirm client access and module restrictions remain server-enforced. Check update/installer workflows and OS signatures.
- Production signing, notarization and installer distribution require approved signing credentials and release verification. Do not publish a stable release from this change alone. No automatic installer execution.
