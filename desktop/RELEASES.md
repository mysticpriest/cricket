# Cricket Desktop — install once, update yourself

## Owner: one-time release bootstrap
The release-build workflow is already committed to `mysticpriest/cricket` main at `.github/workflows/cricket-desktop.yml`. The repository did not contain the desktop app source. Extract the provided owner ZIP and upload its `desktop` folder (not the ZIP) to the repository root, then commit it to main. The workflow runs only when `desktop/**` or the workflow changes, or when manually dispatched. Do not upload node_modules, dist, credentials, local profile data, or database exports.

The Actions job runs tests and creates Windows x64 NSIS and Mac x64/arm64 DMG installers. After all three builds succeed, it creates a **draft** `desktop-v0.10.0` release. Review the artifacts and test an installer on each target platform before publishing the draft. Do not mark a release as prerelease if it should be offered to workers. The repo is public; the installers will be public downloads after publication. Access to the live workspace still requires Cricket credentials.

Release page: https://github.com/mysticpriest/cricket/releases
Actions: https://github.com/mysticpriest/cricket/actions

For every future native desktop release: commit the updated desktop source and increment the version in `desktop/package.json`. The workflow refuses to replace an existing version. Review and publish the new draft. Regular web CRM updates continue to be served directly by Render and do not require an installer release.

## Employees
Install the appropriate published installer once. Windows Setup creates a desktop and Start menu shortcut. Mac DMG contains Cricket.app; quit Cricket, drag the app to Applications, and open it there. Native installs contain Electron; Node/npm are only required when running the source or building an installer. The current source can be run with the included launchers after installing Node.js if needed for testing.

The app checks GitHub 5 seconds after launch and every six hours while open. Click Check for updates anytime (15-second retry throttle). New stable releases show Download update. The app downloads the platform-specific installer, checks its byte length and SHA-256 against GitHub release metadata, then offers Open installer. You decide when to install. Finish calls and save documentation before opening the installer. No forced restarts or silent installation. GitHub's metadata is the trust anchor, not an independent publisher signature; only publish reviewed releases and secure the repository account. Updates ignore drafts, prereleases, older versions and mismatched installers. The Releases button is a manual fallback if a check or download fails. GitHub may temporarily rate-limit anonymous clients.

Local session partitions, layouts and preferences keep the existing `cricket-desktop` userData directory. No database migrations are included. Do not delete this directory during update. Re-sign-in may still be required by Cricket or Quo. The installer is currently unsigned on Windows and ad-hoc signed/not notarized on Mac, so OS warnings or installation restrictions may occur. Do not bypass security controls. Native automatic installation on macOS requires Apple code signing; no signing credentials were supplied. Full unattended update is deliberately not enabled on either platform. The source tests do not prove native installer behavior, Gatekeeper approval or live Quo calling.

## Local development
Windows: `npm.cmd install`, `npm.cmd test`, `npm.cmd start`.
macOS: `npm install`, `npm test`, `npm start`.
To create an installer locally with the relevant SDK and network access: `npm run dist:win` or `npm run dist:mac`. The repository workflow handles normal releases. This source package retains the existing Electron 45.6.0 dependency and pins electron-builder 26.18.0; dependency download and native builds still need CI verification. Commit a reviewed package-lock.json after the first successful dependency installation for repeatable builds.
