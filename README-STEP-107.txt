STEP 107: background listening with notification controls, Library, sender photos in notifications

Do these in order.
1. Supabase -> SQL Editor -> paste supabase/step-107.sql -> Run.
2. Commit and push. Vercel updates the web app; GitHub Actions builds the new APK. No npm install.
3. Supabase -> Edge Functions -> cleanup-files -> paste the new supabase/functions/cleanup-files/index.ts -> Deploy.
   (Keep JWT verification off, as before.) send-push does not change.
4. Install the new APK on Android phones. The new notification controls only exist in the new APK.

Good to know
- The reader has "Minimize and keep listening". A small player stays on screen; the X there or in the notification stops.
- Android app: previous / play-pause / next / stop in the notification and on the lock screen, for audio and PDFs.
- Browsers: controls depend on the phone. Some (iPhone especially) stop the reading voice when you leave the browser.
- Library: open it from a chat's header, a profile, or the Files tab. New uploads are private unless you choose Public.
- Documents you post in a chat are kept in that chat's library, so they outlast the 30-day clean-up.
- Limits: 25 MB a file, 100 MB a person. The Supabase free plan has 1 GB in total: watch Storage usage.
- Deleting an account removes that person's library files.
