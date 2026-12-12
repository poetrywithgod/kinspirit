STEP 85 - CALLS KEEP WORKING WHEN YOU SWITCH TO ANOTHER APP (Android)
A native "call in progress" service keeps the microphone and sound running in the background.
1) Apply (Git Bash):
cd ~/Documents/kinspirit
powershell -Command "Expand-Archive -Force (Get-ChildItem ~/Downloads/kinspirit-step-85*.zip | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName ."
npm test && git add -A && git commit -m "Step 85: calls stay alive in the background" && git push
2) Install the new APK from GitHub Actions. No Supabase change.
3) Test: start a call, press Home or open another app, and keep talking. A "Call in progress" notification shows while it runs.
