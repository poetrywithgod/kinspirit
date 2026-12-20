STEP 101: stop the blank white page (iPhone 6s and other old phones)
- index.html: the start-up page now appears 3 seconds after a script fails to load (was only after 45 s), shows the exact error, and has a "Clear and reload" button that removes the saved app copy (service worker + cache).
- New ErrorBoundary: if a screen crashes while drawing, shows "Something went wrong" with Reload / Clear and reload instead of white.
- vercel.json: missing /assets files now give a real 404 instead of the app page (which looks like a blank screen on old Safari).
Apply: unzip, npm test, commit, push. No npm install needed.
