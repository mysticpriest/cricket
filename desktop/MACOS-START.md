# Cricket Desktop 0.8.0 — macOS source pilot

This is a launchable source ZIP, not a signed or notarized .app or .dmg. It uses the existing production Cricket server, and the same Quo integration, embedded BBB research panel and employee accounts as Windows. It requires internet for the first installation and a supported macOS version and architecture for Electron 45.6.0. The pinned Electron package installs the appropriate binary for the local platform. Install Node.js LTS first from https://nodejs.org/en/download.

1. Extract the ZIP in Downloads. Open Terminal.
2. Run `cd ~/Downloads/CricketDesktop` (change this path if your extracted folder is elsewhere).
3. Run `npm install` followed by `npm start`. Alternatively run `bash Start-Cricket.command` from that folder.
4. Sign into Cricket and Quo. Enable microphone in the toolbar. Allow macOS microphone access when prompted. If denied, check System Settings > Privacy & Security > Microphone for Electron or Terminal, and restart. Do not disable Gatekeeper or other system security features.
5. Test a call to your own number or consenting coworker, two-way audio, the optional one-click handoff, documentation, and BBB research. Incoming caller notifications depend on signed Quo events and the existing server integration.

The Mac shortcut is Control+C; Windows retains Control+Shift+C. If Quo's web UI does not recognize it, open the new-call dialog manually and use Fill Quo number or Copy prospect number. The app never automatically retries calling. Microphone access is requested through the macOS API on the explicit enable action. The stock Electron runtime must supply the required microphone usage description; macOS permission behavior has not been verified on hardware. If the embedded app fails, use Cricket in a regular browser and the official Quo app.

`npm test` runs the offline tests. No real Mac, live Quo login, microphone, or actual call test has been performed for this build. This is not a production-signed Mac installer. No changes to the live server or database are needed. Customize workspace after signing in; layouts save separately per employee on this Mac. Sign out at the end of a shift on a shared computer.
