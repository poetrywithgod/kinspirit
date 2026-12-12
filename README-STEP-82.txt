STEP 82 - NOTIFICATIONS IN THE ANDROID APP (Firebase)

1) Apply the files (Git Bash):
   cd ~/Documents/kinspirit
   powershell -Command "Expand-Archive -Force (Get-ChildItem ~/Downloads/kinspirit-step-82*.zip | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName ."
   npm test && git add -A && git commit -m "Step 82: Android push notifications (FCM)" && git push

2) Firebase: turn on the sending API.
   console.firebase.google.com > Kinspirit > Project settings > Cloud Messaging tab.
   "Firebase Cloud Messaging API (V1)" must say Enabled. If not, click the three dots > "Manage API in Google
   Cloud Console" > Enable.

3) Service-account key (DO NOT paste it in chat, DO NOT commit it):
   Firebase > Project settings > Service accounts > Generate new private key > download the .json.
   Open it in Notepad, select all, copy.

4) Supabase > Edge Functions > Secrets > add:
   Name:  FIREBASE_SERVICE_ACCOUNT     Value: (paste the whole JSON)

5) Supabase > Edge Functions > send-push > replace its code with supabase/functions/send-push/index.ts > Deploy.
   (Verify JWT stays OFF.) No schema change.

6) Get the new APK: GitHub > Actions > "Android APK" > latest run > Artifacts. Uninstall the old app first,
   install the new APK, log in, tap "Turn on" when asked, then Settings > "Send me a test notification".
   Close the app fully and send yourself a message from another account to test it while closed.
