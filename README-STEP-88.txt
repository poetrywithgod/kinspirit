STEP 88 - (1) NOTIFICATIONS SHOW THE FRIEND'S PICTURE + KINSPIRIT BADGE (Android app)
          (2) WEB APP OPENS ON OLDER iPHONES (iOS 12 and newer) AND SAYS WHY IF IT CANNOT
This package is a full sync of the project, so it also contains steps 85-87 if you have not applied them yet.

1) Apply (Git Bash):
cd ~/Documents/kinspirit
powershell -Command "Expand-Archive -Force (Get-ChildItem ~/Downloads/kinspirit-step-88*.zip | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName ."
npm install
npm test && git add -A && git commit -m "Step 88: notification pictures, older iPhone support" && git push

2) Supabase > Edge Functions > send-push: replace the code with supabase/functions/send-push/index.ts and Deploy (Verify JWT stays OFF).
   (The server now sends the sender's picture address with each notification.)

3) Vercel redeploys the web app by itself after the push. Android: GitHub > Actions > "Android APK" > newest run > Artifacts.
   Install the new APK over the old one.

4) Test (Android): close the app, have a friend who has a profile picture message you.
   You should see their round picture with the small Kinspirit icon on its corner. A friend without a picture shows the Kinspirit icon alone.
   Tapping the notification opens that chat.
5) Test (iPhone web): open https://kinspirit.vercel.app in Safari on the oldest iPhone you can find.
