STEP 99 - READ PDF, WORD, EXCEL AND POWERPOINT FILES INSIDE KINSPIRIT

WHAT IT DOES
Tap a file in a chat and it opens full screen in the app, with a Close button, a Save button and zoom buttons. Android's Back button closes it.
  - PDF: pages are drawn one at a time (so big PDFs stay light), zoom in and out, tap the page number (like 3 / 12) to jump to a page.
         Password-protected PDFs ask for the password.
  - Word (.docx): headings, lists, tables and pictures, in a clean page. Links and anything that could run code are removed.
  - Excel (.xlsx, .xls, .ods, .csv): every sheet as a tab (hidden sheets are skipped), column letters and row numbers,
         first 200 rows then "Show more rows". Reads the first 5,000 rows and 40 columns; the screen says when a sheet is longer.
  - PowerPoint (.pptx): a simplified view, one card per slide, with the title, text, tables and pictures. Save the file to see the original design.
  - Text files (.txt) too.
Not shown in the app (the Save button is offered with a clear message): old .doc and .ppt, .rtf, .odt, zip files, and anything over the size limits
(80 MB PDF, 25 MB Word or Excel, 40 MB PowerPoint).
The file cards now say "Tap to read" for files that open in the app.
The "What's new" list mentions it once after the update.

HOW TO APPLY (Git Bash). Step 99 adds four libraries, so "npm install" is needed:
cd ~/Documents/kinspirit
powershell -Command "Expand-Archive -Force (Get-ChildItem ~/Downloads/kinspirit-step-99*.zip | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName ."
npm install
npm test && git add -A && git commit -m "Step 99: in-app reader for PDF, Word, Excel and PowerPoint" && git push

Then open GitHub > Actions > "Android APK" and wait for green. The website updates on its own.

GOOD TO KNOW
- The reading code downloads the first time someone opens a file (about 0.5 MB for a PDF, similar for Excel or Word) and is kept by the browser after that.
  It is deliberately NOT stored with the app's offline files, so the app itself does not get heavier.
- The Excel reader is "@e965/xlsx". The official "xlsx" package on npm is stuck on an old version with known security problems, so the SheetJS team's
  newer release is republished under this name by a third party (github.com/e965/sheetjs-npm-publisher). The code is the same as SheetJS 0.20.3.
- PDFs show as pictures of the pages: text cannot be selected or searched inside the reader yet. Save the file to do that in another app.
- Tested here in a real browser at phone size with real PDF, Word, Excel (.xlsx and .xls), CSV, PowerPoint and password-protected files.
  Not tested on a real Android phone: please try a PDF, a Word file, an Excel file and a PowerPoint file in a chat, and press Back while one is open.
