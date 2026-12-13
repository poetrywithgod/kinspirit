STEP 88b - fixes the Android build error "Value is null" (build.gradle line 16)
cd ~/Documents/kinspirit
powershell -Command "Expand-Archive -Force (Get-ChildItem ~/Downloads/kinspirit-step-88b*.zip | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName ."
git add -A && git commit -m "Step 88b: fix Android version code line" && git push
