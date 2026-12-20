STEP 97 - CALLS MOVE FROM LIVEKIT TO AGORA

WHAT IT DOES
Voice calls, video, screen share, slides, back camera, Bible passages in a call, host controls (mute, mute all, lock, remove),
recording, "away" marks, speaker chooser and the admin minutes meter all work as before, now on Agora.
Nothing changes on the screens, except: the admin meter says Agora and its default plan is 10,000 minutes (Agora's free monthly amount),
and "What's new" mentions the change.

HOW IT IS BUILT (short)
- Sound and video: Agora Video SDK (agora-rtc-sdk-ng). Messages between people in a call (away, recording, Bible passage, host commands):
  Agora Signaling (agora-rtm), because the video SDK cannot send messages. Both libraries are loaded only when a call starts.
- Everyone gets a call number worked out from their account id (src/callIds.ts). A person's screen share uses a second connection
  with the next number, because Agora lets one connection send only one video.
- supabase/functions/agora-token replaces livekit-token (passes, host list, capacity 150, lock memory, remove = 5 minute ban).
- supabase/functions/agora-webhook replaces livekit-webhook (feeds the same minutes meter).

BEFORE YOU PUSH: SET UP AGORA (once, about 15 minutes)
A) console.agora.io > your project.
   - It must be a project with "Secured mode: APP ID + Token". Copy the App ID. Open the project, copy the Primary Certificate (App Certificate).
   - Turn on Signaling (also called RTM) for this project: Project > Features / Products. Without it calls still connect, but names show as "Guest"
     and away marks, Bible passages, mute, lock and remove do nothing.
B) Agora console > RESTful API (top right, or Developer Toolkit): create the Customer ID and Customer Secret and copy both.
C) Agora console > Notifications (Developer Toolkit > Notifications) > your project > add the Notifications webhook:
   URL:    https://mxdvsqmguhjdpoijmcxg.supabase.co/functions/v1/agora-webhook
   Events: Real-time Communication (RTC) > channel events. Tick "user leaves the channel" (108). Ticking 104 and 106 too is fine.
   Copy the signing secret it shows. Agora checks the address when you save, so do part 2 and 3 below FIRST, then come back and save it.

THEN, IN SUPABASE
1) Edge Functions > Secrets. Add these five:
     AGORA_APP_ID             the App ID
     AGORA_APP_CERTIFICATE    the Primary Certificate
     AGORA_CUSTOMER_ID        the RESTful API Customer ID
     AGORA_CUSTOMER_SECRET    the RESTful API Customer Secret
     AGORA_WEBHOOK_SECRET     the Notifications signing secret from C)
2) Edge Functions > Deploy a new function. Name it exactly: agora-token
   Paste supabase/functions/agora-token/index.ts. Turn "Verify JWT" OFF (the function checks the signed-in user itself). Deploy.
3) Same again. Name it exactly: agora-webhook
   Paste supabase/functions/agora-webhook/index.ts. Turn "Verify JWT" OFF. Deploy.
4) SQL Editor > New query > paste supabase/step-97.sql > Run. (It is also at the end of schema.sql.)
   It adds the small table that remembers "microphones locked" and raises the meter's default plan from 5,000 to 10,000 minutes.

HOW TO APPLY (Git Bash). Step 97 changes two libraries, so there is an extra "npm install":
cd ~/Documents/kinspirit
powershell -Command "Expand-Archive -Force (Get-ChildItem ~/Downloads/kinspirit-step-97*.zip | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName ."
rm -rf supabase/functions/livekit-token supabase/functions/livekit-webhook
npm install
npm test && git add -A && git commit -m "Step 97: calls on Agora instead of LiveKit" && git push

Then GitHub > Actions > "Android APK" and wait for green. The website updates on its own.

IMPORTANT: EVERYONE MUST UPDATE
Old versions of Kinspirit (the website before this step, and Android apps built before it) talk to LiveKit. They cannot join a call
with the new version. The website updates by itself (tap "Refresh" on the banner). Android needs the new APK (people on Step 95 or 96 get the
"Update available" prompt). Until both of you have the new version, calls between you will not connect.

AFTER IT WORKS
- Delete the old functions livekit-token and livekit-webhook in Supabase (Edge Functions).
- Delete the secrets LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET.
- LiveKit Cloud > Settings > Webhooks: remove the webhook. You can close the LiveKit project when you are happy.
- Admin > Numbers > "Change plan size or correct the count": enter 10000 and, if you want, the minutes Agora's usage page shows for this month.

HOW TO TEST (two phones, or phone + computer, both on the new version)
1) Start a call. Both hear each other. Names show as @username (not "Guest"). Mute and unmute: the other side's mic icon follows.
2) Switch on the camera on one side: the other sees it. Switch it off: the picture goes.
3) Computer: Share screen. The other side sees it. Stop sharing, then press the browser's own "Stop sharing" button: both must clear.
   Phone: present photos, and show the back camera.
4) Group call as admin / meeting host: Mute all, Lock microphones (a member's mic goes off and cannot be turned on), Unlock, mute one person, remove one person.
   A removed person cannot come back for 5 minutes. A person joining while locked is told it is locked.
5) Show a Bible passage. Someone who joins afterwards sees it too. Close the app on one phone during a call: "They switched to another app".
6) Record a call (Audio and Screen). Refresh the page during a call: it reconnects, and "Tap to hear the call" works.
7) After the first calls: Admin > Numbers should start counting. If it stays at 0 after a day, the Agora webhook (part C) is not set up.

THINGS TO KNOW (please read)
- I could not call real Agora from here (no Agora account). What was checked: the code against Agora's own type definitions, 69 new tests
  (a stand-in Agora for the call engine, and a stand-in room for the app side), and the two server functions run for real in Deno against stand-ins
  for Supabase and Agora (64 checks). The first real call is the real test. If anything fails, send me the red text from the browser console
  (computer: F12 > Console) and what you pressed.
- Host controls work differently under the hood. LiveKit's server forced them. Agora has no such control for the web SDK, so a host's "mute", "mute all",
  "lock" and "remove" are messages that each phone obeys, and a phone only obeys them when they come from a host the server named. "Remove" is also enforced
  by the server (a 5-minute ban). So someone using a hacked copy of the app could ignore a mute or a lock; normal users cannot.
- "Locked" is remembered on the server (call_locks table) so people joining late see it. It resets when the call is empty or after 12 hours.
- Money: Agora bills each person by the minute (audio) and video by size (Agora counts a 720p share as about 4 times one standard minute). A screen share
  or slides join as a second connection and count as an extra person while they last. The admin meter counts connection minutes, so it can read lower than
  your real Agora bill if people use a lot of video. Compare it with the Agora usage page once in a while. The webhook reads Agora's "duration" as seconds
  (Agora does not state the unit; the number is only trusted up to 24 hours per connection). If the meter looks about 1000 times off, tell me.
- The admin meter keeps its internal database names (livekit_usage, livekit_record, admin_livekit_usage). They are only names. Nothing needs moving.
- Capacity: 150 people per call, checked when someone joins (two people joining in the same second could take it to 151 or 152).
- Call numbers are worked out from the account id, so two different accounts could in theory share a number (about 1 in 95,000 for a full
  150-person call, far less for small calls). If that ever happens those two keep dropping each other; it is fixed by one of them using another call.
- Data: the two Agora libraries are about 860 KB together (compressed). They are NOT downloaded when people install or update the app; they are
  fetched in the background when a call rings or starts, and then kept by the phone.
- Video stays small as before (240x180 at 10 frames/s with data saver, 480x360 at 15 otherwise; screen 1280x720 at 5 or 15 frames/s).
- Signaling failing never stops a call: sound and video continue, but names show as "Guest" and the extras are off. The call screen does not warn about it yet.
