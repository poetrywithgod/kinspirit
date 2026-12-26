Kinspirit step 106: kept messages, floating call bar, reaction screen, video calls.

1. Supabase > SQL Editor: run supabase/step-106.sql (safe to run again).
2. Commit and push. Vercel updates the web app; GitHub Actions builds the new APK.

Note: photos, voice notes and files are removed from the server after 30 days (the cleanup-files function).
To keep them longer, set the secret RETENTION_DAYS in Supabase (this uses more storage).
