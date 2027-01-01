# Saarthi mobile device companion

The mobile companion is served by the Saarthi backend at `/saarthi-mobile` and reuses the existing `device-hub.js` pairing, device-token authentication, job queue and result endpoint. It does not create a second account system.

## Connect

1. Sign in to Saarthi AI and open **Plugins → Your devices**.
2. Select **Connect phone or tablet**.
3. Open the companion page on the phone or tablet and confirm the account and device name.
4. Install it from the browser menu:
   - Android/Chrome: **Install app** or **Add to Home screen**.
   - iPhone/iPad/Safari: **Share → Add to Home Screen**.
5. Keep the companion open while Saarthi is working on that device.

## Supported mobile actions

- Device information: platform, browser, screen dimensions, language, online state and coarse hardware hints.
- User-selected files and folders: list, find, search, read, get, write and edit.
- Screen capture: only after the user starts screen sharing and approves the screenshot request.
- Camera: one photo per approved request, with a browser/OS camera permission prompt.
- Microphone: a short recording per approved request, with a browser/OS microphone permission prompt.
- Open HTTPS links in a new tab.

The mobile browser companion intentionally does not execute arbitrary shell commands, inspect other apps, bypass the OS sandbox, read passwords/keys, or silently capture media. Use the existing desktop Saarthi Connect agent for terminal commands. On Android, the existing Termux route can provide a command-line workflow within Termux's granted storage and app permissions.

## Platform notes

- Android browsers generally expose more file and media capabilities than iOS browsers. Folder selection depends on browser support; the file picker is the fallback.
- iOS/iPadOS limits background execution, arbitrary app control, filesystem browsing and screen capture. The companion cannot override those limits.
- The browser companion needs HTTPS, an active network connection and must remain open to receive queued actions.
- Device pairing codes expire after 10 minutes. A device token is stored in local browser storage and can be revoked by disconnecting it or removing the device in Saarthi.

Every queued action is displayed on the device and requires an explicit approval before execution. Media access additionally requires the operating system/browser permission.
