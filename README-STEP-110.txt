STEP 110 (includes 109): host mute, mentions, movable call bar, player close button, logo on notifications

1. Supabase -> SQL Editor -> run supabase/step-110.sql
2. Supabase -> Edge Functions -> redeploy send-push (for the mention notifications).
3. Commit and push, then install the new APK. Everyone should update.
4. Supabase -> Edge Functions: if "livekit-token" is still there, delete it. Very old app versions use it to
   start calls that nobody on the new version can join.
