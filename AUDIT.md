# Production audit, December 2026

Branch `hardening/2026-12-24`, from `main` at `e411bfe`. Every flow was walked in the running app against a local LiveKit server and Postgres. Locations point at the code after the fixes. Test names carry the finding's id where one exists.

**What Zaproom does:** browser video, voice and text chat with no sign-up. **Flows checked:** lobby, creating a room (public or link-only; video, voice or text), the join screen, calls (mic, camera, screen, reactions, chat, people, leave, rejoin), text rooms, the global chat with private messages, one tab at a time, meeting a stranger (wait, match, next, end, no-show), settings, themes, privacy, the admin panel (sign in, overview, visitors, block, delete, live rooms, export, sign out) and the error pages.

**Result:** 41 findings. 37 fixed, 4 deferred. Nothing stopped the project building or running, and there were no stubs, dead buttons or mock data.

## Broken and incomplete flows

| Id | Severity | Where | What was wrong | Fix | Status |
| --- | --- | --- | --- | --- | --- |
| F-39 | high | `src/components/chat/useChatEngine.ts:62`, `src/lib/chat/early.ts` | A message sent within seconds of joining a chat showed as sent but was lost. LiveKit announces people who send no audio or video a few seconds late, and messages from someone not announced yet were dropped. | Hold those messages (50 at most, 20 s) and deliver them when the sender is announced. The server sets the identity, so it can't be faked. | fixed |
| F-41 | high | `src/components/lobby/StartRoomForm.tsx`, `src/components/ProfileFields.tsx`, `src/components/useTypedEarly.ts` | Text typed and options picked before the page's scripts arrived stayed on screen but were not known to the form, so on a slow connection "Start room" refused to work or used the wrong options. | Read the fields once when the page becomes ready. | fixed |
| F-01 | high | `src/components/room/Call.tsx:256` | The "Tap to hear the room" button couldn't be tapped: its container ignores clicks. Someone whose browser blocked sound had no way to turn it on. | The button takes clicks again. | fixed |
| F-02 | high | `src/components/room/Call.tsx:89` | A blocked, busy or missing microphone ended the call. | Device errors show a notice; only connection errors end the call. | fixed |
| F-03 | high | `src/lib/media.ts`, `src/components/room/PreJoin.tsx:193` | One bad device on the join screen turned off both, so a computer without a camera joined muted. | Try each device alone when the pair fails, keep what works and say which one failed. A person who said no isn't asked again. | fixed |
| F-05 | medium | `src/components/room/RoomScreen.tsx:43` | The number of people inside never changed while you got ready to join. | Refresh every 10 s while the page is visible; what you typed stays. | fixed |
| F-06 | high | `src/components/chat/ChatShell.tsx:242` | One draft was shared by every conversation, so a private message half-written to one person could be sent to everyone. | One draft per conversation. | fixed |
| F-07 | high | `src/lib/chat/saved.ts:65` | "Delete saved chats" didn't stick: the open chat wrote them back. | Clearing also empties the open chat, in every tab. | fixed |
| F-08 | medium | `src/components/chat/useChatEngine.ts:79` | On a phone, messages that arrived while the chat list was showing counted as read, and the sender saw "Seen". | A conversation behind the list isn't being read. | fixed |
| F-09 | medium | `src/lib/fetch-json.ts:26`, `src/components/strangers/StrangerScreen.tsx:95` | When the server refused a search for a stranger, the page kept asking forever. | Stop and show the reason on any final refusal. | fixed |
| F-10 | medium | `src/components/room/Call.tsx:213` | With two shared screens, only the first was shown. | Show them all. | fixed |
| F-11 | medium | `src/components/room/SidePanel.tsx:106` | Call chat had its own rules: no sending limit, so fast messages vanished for others while the sender saw them, and drafts were lost when the panel closed. | Same limit and message as text chat; the draft stays. | fixed |
| F-12 | medium | `src/components/ThemeSync.tsx` | "Match device" only followed the device while Settings was open, and the browser bar kept the wrong colour. | Follow the device on every page. | fixed |
| F-13 | medium | `src/lib/storage.ts` | With browser storage blocked, your name and settings were lost at every step. | Keep them in memory for the visit. | fixed |
| F-34 | medium | `src/lib/alone.ts` | A short reconnect could look like "the other person left". | Only count it while connected, after a pause. | fixed |

## Security and data

| Id | Severity | Where | What was wrong | Fix | Status |
| --- | --- | --- | --- | --- | --- |
| F-16 | high | `src/app/api/strangers/match/route.ts:36` | Someone blocked while waiting in line was still matched with a stranger. | Check the block again before the match is handed out. | fixed |
| F-15 | high | `src/lib/livekit.server.ts:123` | Room passes lasted 2 hours, so someone the admin removed could come back with the old one. | 10 minutes. LiveKit renews the pass of people who stay. A pass can still be reused inside those 10 minutes. | fixed |
| F-14 | medium | `src/lib/http.ts:22` | The request size limit trusted the `Content-Length` header; without it, any size was read. | Count the bytes as they arrive and stop at 4 KB. | fixed |
| F-20 | medium | `src/lib/db.ts:22` | Several server instances starting on an empty database at once failed to create the tables. | A lock around the table setup. | fixed |
| F-19 | medium | `src/lib/db.ts:133`, `src/app/admin/` | When the database was down, admin pages crashed, and so did live rooms, which don't need it. | Each page says the database can't be reached, and removing someone still works. | fixed |
| F-21 | medium | `src/lib/visitors.server.ts:178` | Ended blocks, which hold an IP address, were kept forever although the privacy page promises deletion. | Deleted with the other old records. | fixed |
| F-28 | medium | `src/app/privacy/page.tsx:12` | The privacy page didn't mention that room names are logged, and always said "a year" even if the setting differed. | Say both, using the real setting. | fixed |
| F-17 | medium | `src/app/api/rooms/route.ts:11`, `src/app/api/strangers/match/route.ts` | Request limits were so low that about five people behind one address (an office, a mobile network) blocked each other. | Room for about 20 lobbies or 6 people waiting per address. | fixed |
| F-18 | low | `src/app/api/rooms/route.ts:18` | While LiveKit was down, the lobby showed an old list with no time limit. | After 60 s it says the list can't load. | fixed |
| F-23 | low | `src/lib/visitors.ts:126` | A visit to an odd address such as `//` threw an error and wasn't logged. | Read campaign tags without parsing the address. | fixed |
| F-25 | low | `src/lib/admin.server.ts` | Bots counted in "on the site now" and in activity even when hidden. | Same filter as the rest of the overview. | fixed |

## Interface and accessibility

| Id | Severity | Where | What was wrong | Fix | Status |
| --- | --- | --- | --- | --- | --- |
| F-22 | medium | `src/app/globals.css:957` | In a full room on a phone, tiles were stacked over each other. | Tiles keep their height and the grid scrolls. | fixed |
| F-24 | medium | `src/app/globals.css:138` | In high-contrast mode the keyboard focus ring disappeared. | Draw it as an outline there. | fixed |
| F-31 | low | `src/components/room/SidePanel.tsx:42` | The chat and people tabs didn't work with arrow keys. | Standard tab keyboard behaviour. | fixed |
| F-32 | low | `src/components/room/ControlBar.tsx:41` | Closing the reactions picker lost keyboard focus. | Focus returns to its button. | fixed |
| F-30 | low | `src/components/chat/ChatShell.tsx:127` | Searching for someone who isn't there showed an empty list. | "Nobody matches …", also announced to screen readers. | fixed |

## Performance and search

| Id | Severity | Where | What was wrong | Fix | Status |
| --- | --- | --- | --- | --- | --- |
| F-26 | medium | `src/lib/zod.ts` | The full validation library was in every page, a third of its scripts and mostly unused. | The small build, imported so unused parts drop out: 374 KB to 67 KB before compression. | fixed |
| F-04 | medium | `src/components/room/PreJoin.tsx` | The join screen opened the camera and microphone twice, which was slow and made the light blink. | Open them once. | fixed |
| F-35 | low | `src/lib/chat/state.ts` | Saved conversations had no limit. | The newest 50 people, 100 messages each. | fixed |
| F-27 | medium | `src/app/page.tsx:7` | Pages without their own address in the metadata told search engines they were the home page. | Only the home page says so. | fixed |
| F-40 | low | `src/components/Tracker.tsx` | When the visit log refused a visit (more than 120 reports a minute from one address), the page never read the answer, so the browser kept the request open. | Always read the answer. | fixed |
| F-33 | low | `playwright.calls.config.ts` | `pnpm e2e:call` didn't run on Windows, and the tests could silently test another program on the same port. | Its own configuration; reusing a server is opt-in (`PW_REUSE=1`). | fixed |

## Deferred

| Id | Severity | Where | What | Why |
| --- | --- | --- | --- | --- |
| F-29 | low | `src/lib/livekit.server.ts:18` | The lobby lists the 24 busiest public rooms and doesn't say when there are more. | Not reached today; needs a design for browsing more. |
| F-36 | low | `src/app/admin/(panel)/visitors/[id]/page.tsx:23` | A visitor blocked only through a shared address shows as not blocked. | The block itself works. Which wording is right is a product choice. |
| F-37 | low | `src/app/api/admin/login/route.ts:11` | Successful sign-ins count towards the limit of 5 tries in 15 minutes. | Only affects the admin; the strict limit is the safer side. |
| F-38 | low | `src/components/Analytics.tsx:6` | If Google Analytics is switched on, its automatic page-change tracking might send real room addresses. Not verified: analytics is off. | Check before setting `GA_MEASUREMENT_ID`, or switch off "page changes based on browser history events" in Google Analytics. |

## Missing features

**Necessary:** none. Every core flow can be completed.

**Recommended, built (small):**
- Block and unblock a person in private chat. Kept on your device.
- Share a new room from a phone's share sheet.

**Recommended, proposals only:**

| Feature | Why | Effort |
| --- | --- | --- |
| Report a person, with a list for the admin | Strangers meet here, and blocking only helps the person who blocks | 2 to 3 days |
| Age confirmation before meeting a stranger | Expected of random video chat, and possibly a legal question | half a day, plus a policy decision |
| Switch camera, microphone or speaker during a call | Today you have to leave and rejoin | 1 day |
| Only draw the visible part of long people lists | Matters above a few hundred people online | half a day |

## Measurements

Lighthouse on this machine's production build. Single runs on a busy PC, so treat the blocking times as rough. Lighthouse couldn't measure speed on the old home and privacy pages (no result), so they have no "before".

| | Before | After |
| --- | --- | --- |
| Scripts per public page (compressed) | 242 to 246 KiB | 172 to 177 KiB |
| Page weight | 356 to 360 KiB | 287 to 290 KiB |
| Chat on a phone: score, blocking time | 75, 1,170 ms | 100, 20 ms |
| Phone scores: home, strangers, privacy | not measured | 95, 97, 100 |
| Accessibility, best practices, SEO | 100 | 100 |
