STEP 80 - ADMIN SIDE (reports queue, warn / suspend / ban, log, numbers)

1) Apply the files (Git Bash):
   cd ~/Documents/kinspirit
   powershell -Command "Expand-Archive -Force (Get-ChildItem ~/Downloads/kinspirit-step-80*.zip | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName ."
   npm test && git add -A && git commit -m "Step 80: admin side" && git push

2) Supabase > SQL Editor > New query: paste ALL of supabase/step-80-admin.sql and Run.

3) Make yourself the owner. New query, replace YOUR_USERNAME, Run:
   insert into public.admins (user_id, role) select id, 'owner' from public.profiles where username = 'YOUR_USERNAME' on conflict (user_id) do update set role = 'owner';
   (A helper who may warn, suspend and dismiss but not ban:  same line with 'moderator' and their username.)

4) Supabase > Edge Functions > Create a new function named exactly:  admin-action
   Paste supabase/functions/admin-action/index.ts, turn OFF "Enforce JWT verification", Deploy.

5) Open the app > Settings. An "Admin" card appears (only for admins).
