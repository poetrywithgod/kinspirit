STEP 111: calls end properly; "Only me" documents stay on the phone

1. Supabase -> SQL Editor -> run supabase/step-111.sql (this also clears calls stuck on "Call in progress").
2. Commit and push, then install the new APK. Everyone should update.
No Edge Function changes.

Storage:
- "Only me" documents added from My library now stay on the phone and are not uploaded.
  Making one public uploads it then. Private documents added earlier stay where they are.
- Chat, group and public documents are uploaded as before, so other people can open them.
