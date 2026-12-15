STEP 93 - THE WAITLIST GETS ITS OWN SITE (separate from the app)

Why: on kinspirit.vercel.app/join anyone could delete "/join" and reach the real app sign-up.
Now the waitlist is a tiny separate site (folder waitlist-site/) that contains NONE of the app, only the form.

1) Apply (Git Bash):
cd ~/Documents/kinspirit
powershell -Command "Expand-Archive -Force (Get-ChildItem ~/Downloads/kinspirit-step-93*.zip | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName ."
rm -f src/screens/Waitlist.tsx
npm test && git add -A && git commit -m "Step 93: separate waitlist site" && git push

2) Create the second Vercel project (once):
   vercel.com > Add New > Project > import the SAME repo (poetrywithgod/kinspirit).
   Project Name: kinspirit-waitlist
   Root Directory: Edit > choose  waitlist-site
   Framework Preset: Other. Leave build command and output empty. Deploy.
   Your waitlist address is then https://kinspirit-waitlist.vercel.app
   (If Vercel gives a different address, tell me and I will update the app and the preview image.)

3) The old links kinspirit.vercel.app/waitlist and /join now jump to the new address.
