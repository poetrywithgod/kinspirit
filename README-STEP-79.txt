Step 79 - a link for every call

1) Apply the patch
   cd ~/Documents/kinspirit
   powershell -Command "Expand-Archive -Force (Get-ChildItem ~/Downloads/kinspirit-step-79*.zip | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName ."
   npm test && git add -A && git commit -m "Step 79: call links" && git push

2) REQUIRED - run this SQL once in Supabase (SQL Editor > New query > paste > Run):
   supabase/step-79-call-links.sql

How it works: in a call, tap Add > "Copy link" or "Share...". Anyone who opens the link (and signs in)
sees "Join call". The link works for 12 hours after it was last copied; "Make a new link" stops the old one.
Needs no Edge Function change. Apply steps 76-78 first if you have not.
