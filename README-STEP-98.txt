STEP 98 - HOSTS CAN END A GROUP CALL FOR EVERYONE

(Apply AFTER Step 97. This step builds on it.)

WHAT IT DOES
In a group call or meeting, when a host (group admin or meeting host) taps the red button while other people are still in the call,
a choice appears:
  - Leave call (others stay in it)   the call carries on without the host, as before.
  - End call for everyone            the call is over for all.
  - Cancel
If the host is alone in the call, or it is a one-to-one call, or the person is not a host, the red button works exactly as before.

WHY / HOW IT STOPS MINUTES BEING BURNED
1) The host's app tells everyone's app to hang up. People see "The host ended the call." and leave.
2) After 1.5 seconds, if anyone is still connected (asleep, app frozen, phone locked, an old version, messages down),
   the server removes every remaining connection from the call. They cannot slip back in for 1 minute.
   The server removes them, so minutes stop even if their phone never reacts.
3) "Microphones locked" is cleared, so the next call in that chat starts unlocked.
The host's own connection is not removed by the server; the host's app leaves by itself right after.
If the server step fails, the host stays in the call and sees "Could not end the call for everyone. Try again."

HOW TO APPLY (Git Bash)
1) Supabase > Edge Functions > agora-token > paste the new supabase/functions/agora-token/index.ts > Deploy
   (keep "Verify JWT" OFF as before). No new secrets, no SQL.
2) Then in Git Bash:
cd ~/Documents/kinspirit
powershell -Command "Expand-Archive -Force (Get-ChildItem ~/Downloads/kinspirit-step-98*.zip | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName ."
npm test && git add -A && git commit -m "Step 98: hosts can end a group call for everyone" && git push
3) Android: new APK from GitHub > Actions (as usual). Website updates by itself.

HOW TO TEST
- Three people in a group call. The host taps the red button: the choice appears.
- "Leave call": the host leaves, the other two stay and keep talking.
- Join again, then "End call for everyone": the other two phones hang up with "The host ended the call." and the call is gone from the chat.
- Put one phone to sleep (lock the screen) before the host ends it. After a few seconds that phone is also out of the call
  (check Agora console > Usage or the admin minutes meter: it stops counting).
- A member (not a host) taps the red button: they just leave, no choice.

THINGS TO KNOW
- Only the "who is in the call" check and the removal use Agora's REST service, so AGORA_CUSTOMER_ID and AGORA_CUSTOMER_SECRET from Step 97 must be set.
- In a very big call (150) the removal goes 5 people at a time with short pauses, so it can take up to about 15 seconds for the last sleeper.
- Hosts of a meeting can use it too (the meeting's host), the same as group admins.
- The chat's call message does not get a separate "ended" mark for group calls (it never did); the call counts as over when nobody is in it.
- Tested here: the full suite (269 tests, 12 of them new for this step) and the server function run in Deno against stand-ins (the 'end' action has 10 checks).
  Not tested against real Agora: if "End call for everyone" leaves someone connected, send me the red text from the console.
