Step 76 - tap a person in a call, and a group's media/links/docs

Apply:  cd ~/Documents/kinspirit
        powershell -Command "Expand-Archive -Force (Get-ChildItem ~/Downloads/kinspirit-step-76*.zip | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName ."
        npm test && git add -A && git commit -m "Step 76: call people sheet, group media" && git push

ONE EXTRA STEP (only for "Mute for everyone"): redeploy the livekit-token function in Supabase.
  Supabase > Edge Functions > livekit-token > Code, paste supabase/functions/livekit-token/index.ts, Deploy.
  (Keep its JWT setting as it is now.) Everything else works without it.
