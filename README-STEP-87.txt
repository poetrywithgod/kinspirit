STEP 87 - GOOGLE PLAY RELEASE BUILD (signed .aab)

1) Apply (Git Bash):
cd ~/Documents/kinspirit
powershell -Command "Expand-Archive -Force (Get-ChildItem ~/Downloads/kinspirit-step-87*.zip | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName ."
git add -A && git commit -m "Step 87: signed release build for Google Play" && git push

2) Make YOUR upload key on YOUR computer (never send it or its password to anyone, never commit it).
   Needs Java. Check:  keytool -help     (if "command not found", install Temurin JDK 21 from adoptium.net, reopen Git Bash)
   Then (pick your own long password, letters and numbers only):
   keytool -genkeypair -keystore ~/kinspirit-upload.jks -alias kinspirit -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Kinspirit, O=CtrlBuild Technologies, C=NG"
   It asks for a password twice, and a key password: press Enter to reuse the same one.
   BACK UP kinspirit-upload.jks and the password somewhere safe (not only this laptop).

3) Put it in GitHub secrets:
   base64 -w0 ~/kinspirit-upload.jks | clip
   GitHub > kinspirit repo > Settings > Secrets and variables > Actions > New repository secret:
     Name ANDROID_KEYSTORE_B64      Value: paste (Ctrl+V)
     Name ANDROID_KEYSTORE_PASSWORD Value: your password

4) GitHub > Actions > "Android release (Google Play)" > Run workflow > when green, download
   kinspirit-release-aab from Artifacts, unzip: app-release.aab is what you upload to Google Play.

5) Google Play Console (play.google.com/console, US$25 one time): create the app, turn on Play App Signing
   when asked, upload the .aab to Internal testing, add testers by email, fill in the store listing,
   the privacy policy web address, and the Data safety form. I can draft the listing text and privacy policy.
