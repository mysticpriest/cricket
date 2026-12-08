# Cricket Desktop 0.11.0 — Workspace Studio

## Implemented
- Cricket/Pearl palettes, compact three-row native toolbar, grouped panel tools and Workspace Studio. Existing palettes and per-employee layouts are preserved.
- Fixed same-origin navigation destinations for home, CRM, Flow, shifts and additional existing apps; role and confirmed module filtering are navigation conveniences only, and server module checks remain authoritative. Unconfirmed access is hidden until refreshed. No arbitrary URL input or new remote IPC capabilities.
- Per-panel page loading, loaded, failure, offline and renderer-stop indicators; not an indication of login, call or network readiness. Explicit reload or browser recovery only. No automatic restart or redial.
- Confirmation before Quo login/reload, and navigation/reload guards during call handoff or layout editing. No claim that the desktop can detect every active provider call.
- Window placement restoration, clamped to available monitor work area, stored separately from employee layouts. Existing shared login, Quo partitions, secrets and call logic remain untouched.

## Release acceptance still required
- Run npm test in desktop, build and test on Windows/macOS, verify each toolbar control, actual multi-monitor and portrait geometry, offline and crash recovery, and real authorized call handoff. Confirm client access and module restrictions remain server-enforced. Check update/installer workflows and OS signatures.
- Production signing, notarization and installer distribution require approved signing credentials and release verification. Do not publish a stable release from this change alone. No automatic installer execution.
