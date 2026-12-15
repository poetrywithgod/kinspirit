STEP 92 - SHARE TO KINSPIRIT FROM OTHER APPS, PHONE AUDIO LIST, "NEW VERSION" BANNER

1) Apply (Git Bash):
cd ~/Documents/kinspirit
powershell -Command "Expand-Archive -Force (Get-ChildItem ~/Downloads/kinspirit-step-92*.zip | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName ."
npm test && git add -A && git commit -m "Step 92: share into Kinspirit, phone audio list, update banner" && git push

2) ANDROID APP: the app carries its own copy of the screens, so Step 91 (waitlist, admin meter, all users)
   and this step only reach the phone in a NEW APK.
   GitHub > Actions > the newest "Android APK" run > Artifacts > kinspirit-debug-apk. Install over the old app.
   Android will ask about "Music and audio" the first time you tap Audio.

3) WEB APP: after the push, Vercel redeploys. Open Kinspirit in the browser/installed web app, wait ~10 seconds,
   and tap "Refresh" on the banner "A new version of Kinspirit is ready." (Settings > App version shows the build time.)

4) LiveKit meter: Admin > Numbers > Change plan size: 5000, minutes already used: 510 (December, from the LiveKit billing page).

What is new
- Share menu: in WhatsApp, Files, Music or Gallery tap Share and choose Kinspirit. Pick who gets the files.
- Attach > Audio > "Audio on this phone": lists the MP3s and recordings on the phone, newest first, with search and ticks.
  "Browse phone files instead" still opens the phone's file browser.
- Web: banner offering a one-tap refresh when a newer version is ready.
