STEP 84 - SOUNDS FOR NOTIFICATIONS AND CALLS (Android app)
1) Apply (Git Bash):
cd ~/Documents/kinspirit
powershell -Command "Expand-Archive -Force (Get-ChildItem ~/Downloads/kinspirit-step-84*.zip | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName ."
npm test && git add -A && git commit -m "Step 84: notification and call sounds" && git push
2) Supabase > Edge Functions > send-push: paste the new supabase/functions/send-push/index.ts and Deploy.
3) Install the new APK (GitHub > Actions > latest run > Artifacts). Open the app once so it creates the channels.
