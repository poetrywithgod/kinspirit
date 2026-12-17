STEP 95 - UPDATES INSIDE THE ANDROID APP, SIGNED RELEASES, "WHAT'S NEW" LIST

What it does
- Android app: when a newer version exists, a box "Update available" appears every time the app is opened or someone logs in.
  "Update now" downloads the new APK and opens Android's installer, which installs it over the old app (nothing is lost).
- Skipped updates keep coming back at every login for 14 days.
- 3 updates behind: a full-screen "Update required" replaces the app until it is updated.
- After an update, a "What's new" list shows once.
- Settings > "Check for updates" (Android app) looks right now and always offers the update.
- Android phones using the website: after login they see a banner inviting them to install the app (hidden for 7 days after "Not now").
- Every push to GitHub builds a SIGNED APK and publishes it under GitHub > Releases (the app reads that list).

PART 1 - DO THIS ONCE, BEFORE YOU PUSH (the signing key)
Android only installs an update over an app signed with the SAME key. The old APKs used a throwaway debug key that changes
on every build, so this step creates a permanent key. Nobody else may ever see it.

1) Git Bash:
   cd ~/Documents
   keytool -genkeypair -v -keystore kinspirit-upload.jks -alias kinspirit -keyalg RSA -keysize 2048 -validity 10000
   - Choose a password. When it later asks "Enter key password for <kinspirit>", just press Enter (same password).
   - If Git Bash says keytool is not found, use Android Studio's copy instead:
     "/c/Program Files/Android/Android Studio/jbr/bin/keytool.exe" -genkeypair -v -keystore kinspirit-upload.jks -alias kinspirit -keyalg RSA -keysize 2048 -validity 10000
2) Copy the key as text:
   base64 -w0 kinspirit-upload.jks | clip
3) GitHub > poetrywithgod/kinspirit > Settings > Secrets and variables > Actions > New repository secret. Add two:
   ANDROID_KEYSTORE_B64      (paste what you copied)
   ANDROID_KEYSTORE_PASSWORD (the password you chose)
4) KEEP kinspirit-upload.jks and the password in two safe places (for example your cloud drive and a password manager).
   If they are lost, nobody can update again and everyone must reinstall. Do NOT paste them in a chat.
   (The same key is used later for Google Play, so this is not wasted work.)

PART 2 - APPLY (Git Bash)
cd ~/Documents/kinspirit
powershell -Command "Expand-Archive -Force (Get-ChildItem ~/Downloads/kinspirit-step-95*.zip | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName ."
npm test && git add -A && git commit -m "Step 95: in-app updates, signed releases, what's new" && git push

If the Android workflow turns red with "ANDROID_KEYSTORE_B64 secret is missing", Part 1 is not finished. The website still deploys.

PART 3 - FIRST INSTALL (everyone, one time)
The new key is different from the old debug key, so Android will refuse to install over the old app.
1) Wait for GitHub > Actions > "Android APK" to go green (about 5 to 8 minutes). GitHub > Releases now shows "Kinspirit <number>".
2) On each phone: uninstall the old Kinspirit, then install from this link (always the newest APK):
   https://github.com/poetrywithgod/kinspirit/releases/latest/download/kinspirit.apk
   Log in again. Chats and contacts are on the server. Things stored only on the phone (saved media, app lock) start fresh.
   If you use Settings > Backup, make a backup before uninstalling.
3) From now on every update is one tap inside the app. Never uninstall again.
Phones still on an older APK cannot be prompted (they do not have this code yet), so send them the link once.

PART 4 - TEST IT
After step 96 (or any app change) is pushed and Actions is green, open Kinspirit on a phone with this step installed.
You should see "Update available". Tap Update now. The first time, Android asks you to allow installs from Kinspirit
(switch it on, go back, tap Install now). Android then shows its own "Update" box: tap it, then open Kinspirit again.

THINGS TO KNOW
- Android always shows its own confirmation. A fully silent update is impossible outside the Play Store.
- Every push that changes the app is a release, and every release counts as an update. A phone that skips 3 of them is
  switched off until it updates. Pushes that only change waitlist-site, supabase, or README/.md files do not count.
  Put several fixes in one push if you do not want to rush people.
- Each future step should also change src/whats-new.json (the "id" and the list). That is the list people see after updating.
- The "switched off" screen is inside the app. It does not block the server for a modified or very old copy.
- Google Play later: Play updates apps itself. We will switch these prompts off in the Play version and remove the
  "install apps" permission, because Play does not allow it there. Phones with the sideloaded app reinstall once from Play.
- GitHub lets each network look up releases about 60 times an hour; the app saves the answer for 30 minutes.

FILES
New: src/appUpdate.ts, src/nativeUpdate.ts, src/app/AppUpdates.tsx, src/update.css, src/whats-new.json,
     android/.../KinUpdatePlugin.java, tests/step95.test.ts
Changed: .github/workflows/android.yml, AndroidManifest.xml, MainActivity.java, src/app/AppShell.tsx, src/app/SettingsTab.tsx
