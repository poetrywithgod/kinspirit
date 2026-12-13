STEP 90 - notifications work for old AND new app versions
Old app versions keep getting a ready-made notification; the new app gets the picture + badge version.
1) Supabase > Edge Functions > send-push > replace the code with supabase/functions/send-push/index.ts > Deploy (Verify JWT stays OFF).
2) Git (builds the new APK):
cd ~/Documents/kinspirit
powershell -Command "Expand-Archive -Force (Get-ChildItem ~/Downloads/kinspirit-step-90*.zip | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName ."
npm test && git add -A && git commit -m "Step 90: notifications for old and new app versions" && git push
3) GitHub > Actions > newest "Android APK" > Artifacts > install on your phone, open once.
