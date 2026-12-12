STEP 81 - KINSPIRIT AS A REAL ANDROID APP (Capacitor)

The same React app now also lives inside a native Android project (android/). The web app on Vercel is
unchanged and keeps working. The APK carries its own copy of the app and talks to your Supabase server.

1) Apply the files (Git Bash):
   cd ~/Documents/kinspirit
   powershell -Command "Expand-Archive -Force (Get-ChildItem ~/Downloads/kinspirit-step-81*.zip | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName ."
   npm install
   npm test && git add -A && git commit -m "Step 81: Android app with Capacitor" && git push

2) Get the APK without installing Android Studio:
   GitHub > your kinspirit repo > Actions > "Android APK" > wait for green > open the run >
   Artifacts > kinspirit-debug-apk > download, unzip, copy app-debug.apk to your phone and install it.
   (It also runs on every push to main. Re-run any time with "Run workflow".)

3) Later, with Android Studio installed:  npm run android:sync   then   npm run android:open

What is in this step: native Android project, Kinspirit icon and splash, status bar colour, Android back
button, microphone/camera/contacts/notification/biometric permissions, no stale web service worker inside the app.

NOT done yet (next steps, in this order):
 - Native push notifications. Web Push does not work inside an Android app. This needs a free Firebase project:
   send me google-services.json and a service-account key goes in a Supabase secret; send-push then uses FCM.
 - Call foreground service so calls keep running with the screen off.
 - Release signing + Google Play AAB (debug APK is for testing only).
 - iPhone: needs a Mac or cloud build and an Apple developer account (US$99/yr).
