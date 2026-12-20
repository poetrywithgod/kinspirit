STEP 100 - LISTEN TO PDFs, AND A FILES TAB

1) LISTEN TO A PDF (read aloud)
Open a PDF from a chat (or from the Files tab) and tap the speaker button at the top.
  - Tap any paragraph: Kinspirit starts reading from it and keeps going, page after page, until you stop it.
  - Or press Play to carry on from where you stopped last time (the app remembers your place in each PDF), or from the page you are on.
  - Pause carries on from the same sentence. The arrow buttons jump to the previous or next paragraph.
  - The speed button cycles 0.75x, 1x, 1.25x, 1.5x, 2x. The Voice button lists the voices on the phone and remembers your choice.
  - The paragraph being read is highlighted and the page scrolls along with it.
  - Android: a small "Kinspirit is reading aloud" notification keeps it going with the screen off or another app open.
  - Page numbers at the top and bottom of pages are skipped.
Voices: these are the voices already on the phone (free, no limits). Voices marked "online" need internet and usually sound the most natural.
If an online voice fails (for example no internet), it switches to an offline voice by itself.
The voice is built as a swappable part, so a more human cloud voice can be added later without changing the reader.

2) FILES TAB
A new "Files" tab (between Audio and Settings) lists the PDF, Word, Excel, PowerPoint and text files you saved from chats.
Search, filter by type, tap to open. The three dots give: Open, Save to my phone, Share to another app, Delete from this device.
Delete only removes the copy on this phone and it cannot be downloaded again, so the screen says so first.

HOW TO APPLY (Git Bash). This step adds a library, so "npm install" is needed:
cd ~/Documents/kinspirit
powershell -Command "Expand-Archive -Force (Get-ChildItem ~/Downloads/kinspirit-step-100*.zip | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName ."
npm install
npm test && git add -A && git commit -m "Step 100: listen to PDFs, Files tab" && git push

Then open GitHub > Actions > "Android APK" and wait for green. This is the first build that compiles the new Android reading service, so if it turns red send a screenshot of the failed step.

GOOD TO KNOW
- Only PDFs can be read aloud so far (Word, Excel and slides open to read, not to listen).
- Scanned PDFs are only pictures, so there is no text to read: the app says so. Reading those would need text recognition, which is a bigger job.
- Paragraphs are worked out from the layout of each page. Ordinary books and documents come out well; tables, magazines and multi-column pages can be cut in odd places.
- A paragraph that continues onto the next page is read as two parts.
- Tested here in a real browser with a pretend voice (start from a touched paragraph, pause and carry on, next and previous, speed, voices, across pages, the Files tab with search, filter, open and delete) plus 29 new automated tests.
  NOT tested on a real Android phone: the actual voice, the notification that keeps it going with the screen off, and how natural the voices sound on your phone. Please try a book PDF with the screen locked.
