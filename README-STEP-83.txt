STEP 83 - shared links inside the Android app now use https://kinspirit.vercel.app (not https://localhost)
cd ~/Documents/kinspirit
powershell -Command "Expand-Archive -Force (Get-ChildItem ~/Downloads/kinspirit-step-83*.zip | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName ."
npm test && git add -A && git commit -m "Step 83: public links in the Android app" && git push
