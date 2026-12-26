STEP 105: call links, one call at a time, names in calls, weak networks, call details, reactions, phone numbers, formatting

Do these in order.
1. Supabase -> SQL Editor -> paste supabase/step-105.sql -> Run.
   (If you ever run schema.sql again, run step-105.sql again after it.)
2. Commit and push. Vercel deploys the website; GitHub builds the new APK. No npm install, no Edge Function changes.
3. Everyone on Android installs the new APK. Older versions keep opening links in the browser.

Good to know
- A call link now never expires, so anyone who ever got it can join that chat's call. Hosts can remove people from a call.
- A meeting link works until 24 hours after the planned end.
- public/.well-known/assetlinks.json holds the fingerprint of your release signing key. If you publish on Google Play
  with Play App Signing, add Google's "App signing key SHA-256" to that list too.
- Phone numbers are checked for the right shape for the chosen country. They are still not confirmed by SMS.
