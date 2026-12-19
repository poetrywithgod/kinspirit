STEP 96 - QR CODES FOR LINKS, AND A SPEAKER CHOOSER IN THE ANDROID APP

WHAT IT DOES
1) QR codes. Your profile link, a group's invite link, a meeting link and a call link can each be shown as a QR code.
   - The middle of the code holds the person's photo (profile), the group's photo (group), or the Kinspirit app icon when there is no photo
     (also used for meetings and calls, and whenever a photo cannot be loaded).
   - The picture has the name on top and a line saying what the code is for. "Save picture" puts it in Downloads, "Share picture" opens the phone's Share menu.
   - Anyone points their phone camera at it and the link opens, exactly as if you had sent them the link.
   Where to find it:
     Settings > your profile link > "QR code"
     Group info > invite link > "Show QR code"
     Meetings > a meeting > "QR code"
     In a call > add people > "QR code"
2) Speaker chooser (Android app only). In a call, the Speaker button now opens a list: Loudspeaker, Phone earpiece,
   Wired headset, Bluetooth (only the ones this phone can use right now). Pick one and the sound moves there.
   The website keeps its old behaviour (the button just toggles).
3) The "What's new" list says all this, once, after the update.

HOW TO APPLY (Git Bash). Step 96 adds two small libraries, so there is an extra "npm install":
cd ~/Documents/kinspirit
powershell -Command "Expand-Archive -Force (Get-ChildItem ~/Downloads/kinspirit-step-96*.zip | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName ."
npm install
npm test && git add -A && git commit -m "Step 96: QR codes for links, speaker chooser" && git push

Then open GitHub > Actions > "Android APK" and wait for green (5 to 8 minutes). The website updates on its own.

HOW TO TEST
- QR: Settings > "QR code". Scan it with a second phone's camera. It should open your profile link.
  Try a group that has a photo and a group without one. Try "Save picture" and "Share picture".
- Speaker (needs the new APK): join a call with a friend, tap Speaker, pick "Phone earpiece", hold the phone to your ear.
  Then pick "Loudspeaker". Plug in a wired headset or connect Bluetooth earbuds and open the list again.
- Updates (Step 95): if your phone already has the signed APK from Step 95, it will show "Update available" soon after this
  push goes green. Tap "Update now". That is the real test of Step 95.

THINGS TO KNOW
- The Android part (KinSpeakerPlugin.java) could not be run on a real phone here. It is written against Android's official sound
  routing calls, but phones differ. If a choice does not work on your phone, the list says "Could not switch to that" and nothing breaks.
  Tell me the phone model and what you tried, and I will adjust. Bluetooth is the least certain one.
- Saving the picture uses the browser's normal download. In the Android app, "Share picture" is the most reliable way to
  save it (choose "Save to Photos / Files" in the Share menu).
- Group links: only people who can see the group's invite link can show its QR code, the same as before.
- This push counts as an app update for the Step 95 update system (every app push is a release).
- Step 94 is still not in your GitHub (see earlier). Step 96 does not depend on it.

FILES
New: src/qr.ts, src/qr.css, src/app/QrSheet.tsx, src/app/SpeakerSheet.tsx, src/nativeSpeaker.ts,
     android/.../KinSpeakerPlugin.java, tests/step96.test.ts
Changed: src/app/SettingsTab.tsx, GroupInfo.tsx, MeetingsTab.tsx, CallScreen.tsx, src/call.ts, src/whats-new.json,
     MainActivity.java, AndroidManifest.xml, package.json, package-lock.json
