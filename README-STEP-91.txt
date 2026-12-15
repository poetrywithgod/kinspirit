STEP 91 - WAITLIST PAGE, LIVEKIT MINUTES METER, ALL USERS IN ADMIN

1) Apply (Git Bash):
cd ~/Documents/kinspirit
powershell -Command "Expand-Archive -Force (Get-ChildItem ~/Downloads/kinspirit-step-91*.zip | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName ."
npm test && git add -A && git commit -m "Step 91: waitlist page, LiveKit minutes meter, all users in admin" && git push

2) Supabase database (once): SQL Editor > New query > paste the whole of supabase/step-91.sql > Run.
   It is safe to run again.

3) Supabase function (once): Edge Functions > Deploy a new function > Via Editor.
   Name it exactly: livekit-webhook
   Paste supabase/functions/livekit-webhook/index.ts. Turn "Verify JWT" OFF. Deploy.
   (It uses your existing LIVEKIT_API_KEY and LIVEKIT_API_SECRET secrets.)

4) LiveKit Cloud (once): cloud.livekit.io > your project > Settings > Webhooks > Add webhook.
   URL: https://mxdvsqmguhjdpoijmcxg.supabase.co/functions/v1/livekit-webhook
   Use your existing API key to sign it. Save.

5) Set the starting count: Admin > Numbers > "Change plan size or correct the count".
   Plan minutes: 5000 (free Build plan). Minutes already used: copy from the LiveKit dashboard
   (Settings > Project). Counting only starts from step 4, so enter what is used so far.

6) Waitlist page: https://kinspirit.vercel.app/waitlist  (also /join). Share this link.
   Admin > Waitlist shows everyone who joined, with Android / iPhone counts.

Admin > Users now opens with everyone, newest first (50 at a time, "Show more"). Typing a name filters the list.
