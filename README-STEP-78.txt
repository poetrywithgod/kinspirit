Step 78 - user bio + safer "Delete my account"

1) Apply the patch
   cd ~/Documents/kinspirit
   powershell -Command "Expand-Archive -Force (Get-ChildItem ~/Downloads/kinspirit-step-78*.zip | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName ."
   npm test && git add -A && git commit -m "Step 78: bios and safer account deletion" && git push

2) REQUIRED - run this SQL once in Supabase (SQL Editor > New query > paste > Run):
   supabase/step-78-bio-and-delete.sql
   Without it, bios cannot be saved (the app says so) and deleting a workspace/community owner's
   account would still destroy that workspace/community.
