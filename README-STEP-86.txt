STEP 86 - iPHONE PROJECT (Capacitor iOS) + Mac build check on GitHub

1) Apply (Git Bash):
cd ~/Documents/kinspirit
powershell -Command "Expand-Archive -Force (Get-ChildItem ~/Downloads/kinspirit-step-86*.zip | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName ."
npm install
npm test && git add -A && git commit -m "Step 86: iOS project" && git push

2) GitHub > Actions > "iOS build check" runs on a Mac and builds the app for the iPhone simulator (unsigned).
   Green = the iPhone project compiles. This does NOT make a file you can install on a real iPhone.

3) To install on real iPhones and publish on the App Store you need (only you can do these):
   a) Apple Developer Program, US$99/year: developer.apple.com/programs  (approval can take 1-2 days)
   b) In the Apple developer site: an App ID  com.kinspirit.app  with Push Notifications turned on
   c) A distribution certificate + provisioning profile (I will guide you step by step once a) is approved)
   d) An App Store Connect record for Kinspirit, then TestFlight for testers

4) What works on iPhone now / later
   Works now in the build: chat, calls, voice notes, files, Bible, everything the web app does inside the app shell.
   Later steps: iPhone notifications (Apple push key .p8 + Firebase iOS app + send-push update),
   calls in the background (audio mode is switched on; ringing screen needs CallKit), TestFlight/App Store release.
