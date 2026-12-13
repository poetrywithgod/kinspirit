STEP 89 - send-push: clearer logs + removes stale web subscriptions (VAPID 403)
Only one file changes: supabase/functions/send-push/index.ts
1) Supabase > Edge Functions > send-push > replace the code with the file from this zip > Deploy (Verify JWT stays OFF).
2) Optional git (keeps the repo in step): 
cd ~/Documents/kinspirit
powershell -Command "Expand-Archive -Force (Get-ChildItem ~/Downloads/kinspirit-step-89*.zip | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName ."
git add -A && git commit -m "Step 89: send-push logging and stale web subscription cleanup" && git push
3) Send yourself a message, then Edge Functions > send-push > Logs: you will see "push sent android-app" or "push failed android-app <code>".
