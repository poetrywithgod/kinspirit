# Kinspirit on Android (Play Store)

Kinspirit is already an installable web app. The simplest real Android app is a **Trusted Web Activity**:
a thin Android shell that opens https://kinspirit.vercel.app full screen, with no browser bar.
Why this and not a separate native rebuild: push notifications, calls (LiveKit), the share menu,
file saving and every future update keep working from the same code. You push to GitHub, Vercel
deploys, and the app on phones updates itself. No Android Studio is needed.

## 1. Make the Android package (about 10 minutes)

1. Open https://www.pwabuilder.com and enter `https://kinspirit.vercel.app`.
2. Let it check the app. It should show the manifest and service worker as passing.
3. Choose **Package for stores > Android**.
   - Package ID: `com.kinspirit.app`
   - App name: `Kinspirit`, short name `Kinspirit`
   - Signing key: choose **New** and keep the downloaded key file and its password safe.
     Losing it means you can never update the app. Back it up somewhere other than this laptop.
4. Download the zip. It has `app-release-bundle.aab` (for Google Play), an `.apk` (to install and test
   directly) and `assetlinks.json`.

## 2. Remove the address bar (Digital Asset Links)

Without this step the app shows a browser bar at the top.

1. Open the `assetlinks.json` PWABuilder gave you. Copy its contents.
2. Replace the contents of `public/.well-known/assetlinks.json` in this project with it.
3. Commit and push. After Vercel deploys, check
   https://kinspirit.vercel.app/.well-known/assetlinks.json shows the same text.
4. If you publish on Google Play with Play App Signing, also add the **App signing key SHA-256**
   from Play Console > Setup > App signing as a second entry in the same file.

## 3. Test on a phone

Copy the `.apk` to a phone, install it (allow installs from this source), open it.
Check: sign in, send a message, voice note, start a call, share a file to Kinspirit from another app.

## 4. Publish on Google Play

1. Make a Play Console developer account (one-time US$25 fee).
2. Create the app, upload the `.aab`, fill in the store listing (description, screenshots, icon),
   the privacy policy address, and the Data safety form.
3. Start with **Internal testing**, add testers by email, then promote to production.

## Not covered by this

- **iPhone:** an App Store app needs a native shell (Capacitor) and a Mac to build it. iPhone users
  can install the web app from Safari (Share, Add to Home Screen).
- **True screen capture on phones** and a few other native-only abilities need a native shell later.
