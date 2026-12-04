# Cricket Desktop 0.8.0 — personal calling workspace

Cricket Desktop is a source-launchable Electron application for Windows and macOS. It connects to the existing production Cricket server and official Quo web application. No additional Cricket backend deployment is necessary. This package is not a signed executable, app bundle, or installer.

## Quick start

1. Close any previous Cricket Desktop version before launching this one. End active calls in Quo and save documentation first.
2. Install Node.js LTS from https://nodejs.org/en/download if it is not installed. Extract this ZIP into a fresh folder.
3. **Windows:** double-click `Start-Cricket.cmd`. Alternatively, open PowerShell in the extracted CricketDesktop folder and run `npm.cmd install` then `npm.cmd start`.
4. **macOS:** open Terminal in the extracted CricketDesktop folder and run `npm install` then `npm start`, or `bash Start-Cricket.command`. Allow microphone access when explicitly prompted. See MACOS-START.md. Do not disable operating-system security protections.
5. Sign in to Cricket using your employee profile and sign in to Quo. Select Flow dialler and your authorized outgoing line. Enable microphone and (optionally) one-click pilot. Test a call to your own number or a consenting coworker.

## Embedded research

The saved HTTPS BBB page from the existing CRM/Flow dialler call action is opened in a third independent browser view **inside the same desktop window**. No research BrowserWindow is created. Incoming caller cards can also open a matched BBB profile. The panel scrolls and navigates as the real website. It has Back, Forward, Refresh BBB, Open BBB in browser, and Show/Hide BBB controls. It loads the next URL in the same view. It does not bypass CAPTCHA or site access controls. If BBB blocks rendering or navigation outside approved BBB origins, use the explicit browser fallback. CRM and Quo session partitions remain separate; BBB has its own ephemeral partition, all permissions and downloads denied, no Node integration, no preload bridge, sandbox enabled, and exact HTTPS BBB host restrictions.

## Customize workspace

After signing into Cricket, click **Customize workspace** in the top toolbar. Choose side-by-side columns or stacked rows. Drag the preview panels to reorder them; arrows offer the same move action. Drag dividers or adjust sliders to change relative sizes. Pick a layout preset (All panels, Calling focus, Research focus, CRM only) or create your own arrangement. Choose which auxiliary panels are visible and whether to reveal research on every call. Select Midnight, Ocean, Forest, Graphite, Plum, Sand or Daylight. Save workspace; Cancel discards changes, Reset layout restores defaults in the editor. Finish active calls before editing. Live views are hidden temporarily during editing, not destroyed or reloaded. The live layout applies after saving, with minimum-size adjustments for the window. The toolbar can also adjust the Quo panel width in steps and hide/reveal panels. Quo is revealed when a call is requested; if research auto-reveal is disabled, the next BBB URL still loads and can be manually shown.

The selected workspace and palette are stored in the Electron application data directory, keyed by the authenticated Cricket office ID and employee ID, not their email. This distinguishes named staff profiles that share credentials. Settings survive reopening the app on the same device. Sign out between shifts. Layouts are device-local, not synchronized to other computers; no CRM records, passwords or call data are stored in the workspace preferences file. Switching identities clears the research view. The palette applies to the desktop shell and Flow Dialler, with coordinating accents in CRM. Quo and BBB keep their native website designs.

## Existing calling behavior

The existing Quo telephone handoff, microphone permission opt-in, optional verified one-click pilot, copy number, webhook documentation, priority queue and incoming caller lookup remain in place. The one-click pilot only submits a verified, uniquely identified call control after an explicit employee action. It does not auto-retry or dial unattended. If Quo changes the UI, manually open the call dialog and use Fill Quo number or Copy prospect number. Calls are made by Quo. Provider account policies and authorized line access still apply. The macOS-specific shortcut and microphone request behavior from 0.7.1 are retained. If Quo calling is unavailable, use the official app/browser.

## Verification

Run `npm test` to execute all 16 offline Node tests. They cover the existing phone handoff and security policies, workspace validation, employee identity separation, layout geometry, and theme generation. All JavaScript files were syntax-checked. This package has not been run with an authenticated Windows/macOS Electron session, BBB live rendering, microphone, or a real Quo call. Live resizing is through the preview editor, not dragging native webviews directly. Do not assume one-click calling succeeds until confirmed on the actual device.

## v0.9 · Floating workspaces and named shifts
Use Float CRM, Float BBB or Float Quo in the top toolbar. Each floating window has a normal operating-system title bar and resize handles; move to another monitor, resize or minimize it. Closing a floating window docks it, rather than reloading its site. Dock all restores the main workspace. Window positions and sizes are saved per signed-in employee on this device. The layout editor still supports docked presets and seven color palettes.

Use **Shift tracker** to choose Leon, Stefan, Lazar, Gemo or Sead and clock in (Clover Official). Calls prepared during a named shift retain the shift ID even if documentation happens later. Clock out at handover. Each account can have one active named shift; a worker name cannot be clocked in twice. Admins see office-wide verified counts; agents see their own account's shift history. Names are self-reported, not separate credentials. Calls without a shift are not counted in named reports.

Clover Official employee sessions now have a 24-hour absolute sign-in limit on the server instead of a 20-minute idle timeout. Sign out and back in once to apply the new policy. Other workspaces and platform administrators retain their existing timeout. Sign out when leaving a shared device. Quo has its own session policies. This is a source package, not a signed installer. Native Windows and macOS testing is still required.
