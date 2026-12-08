KINSPIRIT - BIBLE IN THE CALL DOCK

1) Unzip over your project (your usual one-line command works).
2) Test now (no setup needed): start a call, tap "Bible" in the tools. KJV works offline.
3) To get NIV, NKJV, NLT, NASB, Amplified, GNT and others:
   a) Make a free account at https://scripture.api.bible and create an API key.
   b) Supabase -> Edge Functions -> Secrets -> add  API_BIBLE_KEY = your key
   c) Supabase -> Edge Functions -> Deploy a new function named  bible-proxy
      and paste in supabase/functions/bible-proxy/index.ts
      (turn OFF "Enforce JWT verification" for it, same as livekit-token).
   d) In your API.Bible dashboard, choose which Bible versions your key may use.
4) git add -A, commit and push; Vercel redeploys.
