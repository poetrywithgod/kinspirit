STEP 82b - fixes the Android build (launcher icon background reference)
cd ~/Documents/kinspirit
powershell -Command "Expand-Archive -Force (Get-ChildItem ~/Downloads/kinspirit-step-82b*.zip | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName ."
git add -A && git commit -m "Step 82b: fix Android icon resource" && git push
Also adds the missing colors.xml.
