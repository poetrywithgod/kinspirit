STEP 102: settings at the top, collapsing settings, proper Back button, photo viewer, nicer bottom bar, links in chat
- Settings gear moved to the top bar, just left of your photo (tap again to return to Chats). The bottom bar is now 5 tabs: Chats, Meetings, Contacts, Audio, Files.
- Settings sections (About me and my link, Account and security, Communities and workspaces, Notifications, Storage and data, Call recordings, Appearance) are closed until tapped; opening one closes the other.
- Back button / swipe goes back one screen at a time (new src/backStack.ts): group info, photo viewer, profile, document reader, open chat, new group, any tab other than Chats. On the Chats home in the Android app the first press shows "Press back again to exit"; a second press within 2 seconds leaves the app.
- Tapping your photo (top bar or Settings) shows it full screen. "Change photo" is a separate button there and in Settings. Other people's photos already open from their profile.
- Chat list: extra space under the last chat; the + button sits higher so it no longer covers the last time.
- Bottom bar restyled: more height and padding, rounded top edge, soft shadow, a pink pill behind the open tab, muted other tabs, small animation.
- Links in chat messages are underlined, coloured and open when tapped. A pasted link also shows a card with site, title, description and picture (turned off in Data saver).
- NEW Edge Function supabase/functions/link-preview. Deploy it (Supabase -> Edge Functions -> new function named link-preview, paste index.ts) and turn OFF "Enforce JWT verification", same as bible-proxy. No secrets needed. It refuses private/local addresses.
- Usernames and the pin icon are unchanged.
Apply: unzip, npm test, commit, push. No npm install needed. Then deploy link-preview.
