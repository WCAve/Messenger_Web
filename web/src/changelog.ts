/**
 * What's new, newest first, shown in a popup after an update (WhatsNew.tsx) and under ⋮ → What's new.
 * Every change people will notice gets a line here, in plain words, in the same commit as the change.
 * `id` must be unique and only ever grow (a date, with -2, -3 … for a second entry that day): the
 * popup shows every entry newer than the last one this browser has seen.
 */
export interface ChangelogEntry {
  id: string;
  date: string; // shown as is
  items: string[];
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    id: '2026-12-31',
    date: '31 December 2026',
    items: [
      'One odd message (an impossible date, a strange reaction) can no longer leave you with an empty page, and very long messages or bad web pages no longer freeze the app.',
      'Edits and sharper photos now only count when they come from the person who sent the message. If someone else deletes a message of yours, you keep a copy: click it to see it.',
      'Signing out also stops your other tabs, and changing the password signs every browser out.',
      'Received files are no longer downloaded when the disk is almost full, and disguised file names (a program that looks like a photo) show their real name.',
      'Fixed: exporting a chat could fail on a long file name with an emoji in it.',
    ],
  },
  {
    id: '2026-12-28',
    date: '28 December 2026',
    items: [
      'Pasting a GIF you copied from a website (“Copy image”) now sends the moving GIF. Before, only its first frame was sent, as a photo.',
      'Security: link previews can no longer reach devices on your own network through an unusual way of writing an address.',
    ],
  },
  {
    id: '2026-12-24-6',
    date: '24 December 2026',
    items: ['Fixed (WhatsApp): in a chat you had already read, an old message that WhatsApp delivered a second time could show up as unread.'],
  },
  {
    id: '2026-12-24-5',
    date: '24 December 2026',
    items: ['Photo editor: text now starts in a plain font. Impact is still there to choose.'],
  },
  {
    id: '2026-12-24-4',
    date: '24 December 2026',
    items: [
      'Edit a photo before sending it: click “Edit” on the photo above the message box. You can crop and turn it, draw, mark, add arrows, boxes and circles, hide a part, and put text on it (also in Impact, for memes).',
      'Photo viewer: scroll to zoom in where your mouse is, drag to look around, double click to zoom in and back. On a phone: pinch.',
    ],
  },
  {
    id: '2026-12-24-3',
    date: '24 December 2026',
    items: ['Fixed (WhatsApp): GIFs you send now arrive as a moving GIF, with the caption under it, instead of a file to download.'],
  },
  {
    id: '2026-12-24-2',
    date: '24 December 2026',
    items: ['Picking a GIF now shows it large first, so you can add a caption before it’s sent. Just press Enter to send it without one. Text you had already typed is filled in as the caption.'],
  },
  {
    id: '2026-12-24',
    date: '24 December 2026',
    items: ['Photos and videos with a long text: the text now goes on under the picture, instead of stretching the message and leaving an empty area beside it.'],
  },
  {
    id: '2026-12-23',
    date: '23 December 2026',
    items: [
      'Fixed (Signal): stickers from your own packs could show up on phones as a voice message that won’t play. They now arrive as a picture. Ones you already sent stay as they are.',
      'Fixed (Signal): files with a space, bracket or accent in their name, like “my photo (1).jpg”, couldn’t be sent with the newest Signal API (0.102).',
    ],
  },
  {
    id: '2026-12-16-2',
    date: '16 December 2026',
    items: ['Motion photos stored as a photo plus a video before: the ones WhatsApp didn’t answer for the first time are tried again on the next starts.'],
  },
  {
    id: '2026-12-16',
    date: '16 December 2026',
    items: [
      'WhatsApp motion photos show as one photo with “▶ Motion”: click it to play the moving part. Before, they showed as a photo plus a separate short video. Recent ones already stored that way are joined after the update.',
      'Fixed (Signal): group messages you send from here showed up on your phone as if someone else sent them (on the left, with a notification). They now show as your own, on the right.',
    ],
  },
  {
    id: '2026-12-14',
    date: '14 December 2026',
    items: [
      'Fixed (Signal): when someone edited a message a second time (or more), only the first edit showed up here.',
      'Fixed (WhatsApp, GOWS engine): opening a chat on your phone now marks it read here too. Before, only “mark as read” from the chat list came through.',
    ],
  },
  {
    id: '2026-12-12',
    date: '12 December 2026',
    items: [
      'Fixed (WhatsApp, GOWS engine): chats you read on your phone often stayed unread here, mostly after WhatsApp’s connection had dropped (e.g. overnight) and for chats WhatsApp names by a privacy id instead of a phone number.',
    ],
  },
  {
    id: '2026-12-10',
    date: '10 December 2026',
    items: [
      'Fixed: in group chats, reactions under a message showed up beside the sender’s picture instead of under the message.',
      'Stickers in a chat have a ☆ in their hover menu: add them to your favourite stickers straight from the chat (Signal stickers too, also from packs you haven’t installed). A sticker you had removed comes back when you make it a favourite.',
    ],
  },
  {
    id: '2026-11-24-13',
    date: '24 November 2026',
    items: ['Messenger Web can be installed as an app on your phone or computer (Chrome: ⋮ → “Install app” / “Add to Home screen”), with a proper app icon. It also works with a proxy password in front of it.'],
  },
  {
    id: '2026-11-24-12',
    date: '24 November 2026',
    items: [
      'Sort your stickers, one at a time: swipe right (or →) to keep, left (or ←) to throw away, ↓ to skip, and add search words on the way. Open it from the sticker manager (“Start sorting”) or Settings → Stickers. Undo goes back a step.',
      'Look-alikes: for stickers that are the same picture in different files, keep the best copy; the others go and their search words and use count move to it. Or say they’re not the same.',
    ],
  },
  {
    id: '2026-11-24-11',
    date: '24 November 2026',
    items: [
      'Group chats show the sender’s profile picture beside their messages.',
      'Click a name or picture in a group chat to see that person’s profile (number, label, about), with a button to message them.',
      'Click a profile picture (in someone’s profile or contact info, or a group’s picture) to see it big.',
    ],
  },
  {
    id: '2026-11-24-10',
    date: '24 November 2026',
    items: [
      'Stickers can have search words: hover a sticker in the picker and click ⋯ (or right-click it) → “Search words…”. Searching for one of them finds that sticker first. Works for Signal pack stickers too.',
      'Sticker search learns: when you send a sticker you found by searching, those words stick to it, so it comes up first next time. You can see and remove learned words in the same place.',
      'Remove a sticker straight from the picker (⋯ → Remove from stickers), with “Undo” for a few seconds.',
      'Look-alike stickers (the same sticker saved as different files) are now spotted in the background; Settings → Stickers shows how many. Nothing is removed: they’re for sorting out later.',
    ],
  },
  {
    id: '2026-11-24-9',
    date: '24 November 2026',
    items: ['Signal sticker packs can be hidden in the sticker manager (Hide / Show). They stay installed in Signal, but no longer show in the sticker picker, its search or your most used.'],
  },
  {
    id: '2026-11-24-8',
    date: '24 November 2026',
    items: [
      'Emoji, GIFs and stickers each have their own button next to the message box.',
      'The emoji/GIF/sticker window can be made bigger: drag the bar at its top, or click ⤢ to fill most of the chat (and again to shrink it). Your size is remembered.',
      'The 📎 button opens a menu: Photos & videos, Document (sent as a file, at full quality), Contact and Poll.',
    ],
  },
  {
    id: '2026-11-24-7',
    date: '24 November 2026',
    items: [
      'Fixed: with WhatsApp’s browser-free engine (GOWS), messages you sent from your phone could end up in “Message yourself” instead of the chat they belong in (mostly group messages). They’re moved back to their own chats, and the last two weeks are fetched again once so nothing is missing.',
    ],
  },
  {
    id: '2026-11-24-6',
    date: '24 November 2026',
    items: [
      'Picture search for stickers: find stickers by what’s in them, in Dutch or English (“kat”, “thumbs up”, “huilen”). It’s optional: choose and download a model in Settings → Stickers (Compact 228 MB or Full quality 894 MB). It runs on your own server, and your stickers are looked at once in the background. Results show under “Looks like” in the sticker search.',
      'Settings → Stickers also shows how far reading the text in your stickers is.',
    ],
  },
  {
    id: '2026-11-24-5',
    date: '24 November 2026',
    items: ['Sticker search: the “still reading” count now keeps up by itself while the picker is open.'],
  },
  {
    id: '2026-11-24-4',
    date: '24 November 2026',
    items: [
      'Sticker search: a search box in the sticker picker. It finds stickers by the text in them (the app reads it, in the background: the first time that takes about 45 minutes for all your stickers), your packs by name, and Signal stickers by emoji or pack (“laugh” finds 😂 stickers). A small typo is fine.',
      'Big sticker collections show 300 at a time, with “Show more”, in the picker and the sticker manager.',
    ],
  },
  {
    id: '2026-11-24-3',
    date: '24 November 2026',
    items: [
      'Stickers: the WhatsApp sticker collection no longer stops at 500 (older ones fell off before; those are back). The same sticker received several times now shows once.',
      'Stickers: a ⭐ tab in the sticker picker with your favourites and the stickers you send most (already filled from what you sent before). Hover over any sticker and click the star to make it a favourite. Kept on the server, so the same on every device.',
    ],
  },
  {
    id: '2026-11-24-2',
    date: '24 November 2026',
    items: ['Under the hood: the app now runs on Debian instead of Alpine Linux (a step towards searchable stickers), with a newer ffmpeg for video conversion. Nothing should look different; if videos, iPhone photos or Quick Sync act up, say so.'],
  },
  {
    id: '2026-11-24',
    date: '24 November 2026',
    items: ['Fixed: WhatsApp chats you read on your phone stayed unread here with the GOWS engine. Reading on your phone (and “Mark as unread” there) now comes through again. Chats that are still unread from before: open them once, or use “Mark all as read”.'],
  },
  {
    id: '2026-11-23-5',
    date: '23 November 2026',
    items: ['Fixed: WhatsApp member tags didn’t update with the GOWS engine (it doesn’t say when someone changes their tag). The app now looks again every 10 minutes or so while a group is active, and also when you open group info.'],
  },
  {
    id: '2026-11-23-4',
    date: '23 November 2026',
    items: ['The formatting tip that popped up over the message box is gone. Instead there’s a formatting button (A) next to it: select text and pick Bold, Italic, Strikethrough, Monospace or Spoiler (Signal only); pick it again to take it off. The shortcuts still work (Ctrl+B, Ctrl+I, Ctrl+Shift+X, Ctrl+Shift+M).'],
  },
  {
    id: '2026-11-23-3',
    date: '23 November 2026',
    items: ['Fixed: a Signal reply sometimes showed “Attachment” in its quote when the quoted message was plain text. It now shows the quoted message’s text.'],
  },
  {
    id: '2026-11-23-2',
    date: '23 November 2026',
    items: [
      'Fixed: on WhatsApp with the GOWS engine, a message with a link whose preview has no picture failed with “Not sent”. Such links now go with WhatsApp’s own preview, and if our preview fails for any other reason the message still goes.',
    ],
  },
  {
    id: '2026-11-23',
    date: '23 November 2026',
    items: [
      'Fixed: Signal stopped connecting (“Can’t reach Signal”) after the Signal container updated itself to version 0.102, which lists the linked account in a new way.',
    ],
  },
  {
    id: '2026-11-17-7',
    date: '17 November 2026',
    items: [
      'WhatsApp works with WAHA’s GOWS engine as well as WEBJS. GOWS runs without a browser, so it can’t freeze the way WhatsApp Web does. With GOWS, a few things only work on your phone: pinning messages, archiving (here it archives in Messenger Web only), contacts’ “about” text and blocking. Settings → WhatsApp shows which engine runs.',
      'Fixed: the page could go blank when a pinned message appeared in a chat that had none.',
    ],
  },
  {
    id: '2026-11-17-6',
    date: '17 November 2026',
    items: [
      'WhatsApp: when WhatsApp Web is slow and a message shows “Not sent” but did go out after all, the mark now goes away by itself. Replies sent while it’s slow stay real replies instead of becoming “quoted as text”.',
    ],
  },
  {
    id: '2026-11-17-5',
    date: '17 November 2026',
    items: [
      'Pinned messages: pin a message for 24 hours, 7 days or 30 days (📌 in its toolbar). Pinned messages show in a bar under the chat’s name; click it to go to the message (with several, each click moves on to the next). Pins made by others or on your phone show up too. Signal can only pin in groups from here, so in one-to-one Signal chats the button is greyed out.',
    ],
  },
  {
    id: '2026-11-17-4',
    date: '17 November 2026',
    items: [
      'Record voice messages: the microphone button (where Send is when the box is empty). Stop, listen, then send; Esc throws it away. WhatsApp gets a real voice message; Signal a playable audio file (its API has no voice-message flag).',
      'Select several messages (✓ in a message’s toolbar, then click others) to copy, forward or delete them at once. Esc stops selecting.',
      'Contact cards: shared contacts show as a card with “Message” and “Copy number”. Share one with the person button next to the poll button, or /contact. On WhatsApp it’s a real contact card; Signal’s API can’t send those, so there it’s the name and number with a contact file to save.',
      'Contact info shows the groups you have in common (Signal and WhatsApp).',
      'Voice messages play on: when one ends, the next voice message in the chat starts.',
    ],
  },
  {
    id: '2026-11-17-3',
    date: '17 November 2026',
    items: [
      'The row of quick reactions above a message now shows the emoji you react with most (counted from your reactions, also the ones from your phone; recent ones count more), filled up with the usual ones. Settings → Chats → Quick reactions switches between “Most used” and “Usual”.',
    ],
  },
  {
    id: '2026-11-17-2',
    date: '17 November 2026',
    items: ['The little toolbar next to a message (react, reply, forward …) and its row of reactions no longer vanish while you move the mouse to them: they stay for half a second after you leave the message.'],
  },
  {
    id: '2026-11-17',
    date: '17 November 2026',
    items: [
      'Slash commands: type / at the start of a message for the list. /shrug, /tableflip, /unflip, /lenny, /me, /mock (sPoNgEbOb TeXt), /spoiler (on WhatsApp: hidden behind “Read more”), /gif, /sticker, /poll Question | option | option, /file, /mute, /unmute, /pin, /unpin, /archive, /unarchive, /unread, /timer (Signal), /search, /export and /info.',
      'To send a message that starts with a slash, start it with //.',
    ],
  },
  {
    id: '2026-11-16-2',
    date: '16 November 2026',
    items: [
      'WhatsApp: when WAHA quietly stops passing new messages on (they then only came in with the ↻ button), Messenger now notices within a few minutes by itself, fetches what was missed and connects to WAHA again. If that doesn’t help, it restarts the WhatsApp session in WAHA (at most once an hour). The log says when this happens.',
    ],
  },
  {
    id: '2026-11-16',
    date: '16 November 2026',
    items: ['Fixed: the “What’s new” window opened on every refresh.'],
  },
  {
    id: '2026-11-13-10',
    date: '13 November 2026',
    items: ['Dark green theme: unread chats stand out more, with a bright green count and time. Muted chats with unread messages now show a calmer green count instead of grey.'],
  },
  {
    id: '2026-11-13-9',
    date: '13 November 2026',
    items: ['Click a sticker (Signal or WhatsApp) to see it large in the photo viewer; you can download it there too.'],
  },
  {
    id: '2026-11-13-8',
    date: '13 November 2026',
    items: [
      'Photos in chats load as small versions (thumbnails) instead of the full file: much faster, lighter to scroll through, and sharper-looking. Clicking still opens the original, and downloading or forwarding sends the original too.',
      'While a photo or video loads you see a blurred preview of it, and videos show a still from the video instead of black. The media overview in a chat’s info uses the small versions too.',
      'Phone photos taken sideways or upside down are always shown the right way up.',
      'Fixed: a message that arrived just while you opened a chat could be missing from it until you refreshed.',
    ],
  },
  {
    id: '2026-11-13-7',
    date: '13 November 2026',
    items: ['Upright videos whose size wasn\u2019t known yet no longer show with wide black bars: the video takes its own shape as soon as it starts loading.'],
  },
  {
    id: '2026-11-13-6',
    date: '13 November 2026',
    items: [
      'Opening a chat full of photos and videos no longer jumps around: every photo, GIF, video and link picture gets its final size straight away, before it has loaded. Videos only start loading once you scroll near them. (For older messages the sizes are filled in once in the background after the update.)',
    ],
  },
  {
    id: '2026-11-13-5',
    date: '13 November 2026',
    items: [
      'Fixed: opening a chat could take several seconds now and then. Saving to the database (for example marking a chat read) waited for the disk each time, and on a busy server that held everything else up. Saving no longer waits like that, and marking read saves everything in one go.',
    ],
  },
  {
    id: '2026-11-13-4',
    date: '13 November 2026',
    items: [
      'Video chip: videos it can’t read itself (phone videos filmed upright, some 10-bit videos) are no longer tried on it first; the processor only reads them and the chip does the resizing and the rest, so much less load on the processor. Videos made smaller go from 60 to 30 frames per second, which leaves more quality for each picture.',
    ],
  },
  {
    id: '2026-11-13-3',
    date: '13 November 2026',
    items: [
      'Fixed: big videos to WhatsApp failed with “request entity too large”. WhatsApp (through WAHA) takes files up to about 36 MB, so videos for WhatsApp are made smaller to that size; the message box says so. Signal stays at 95 MB. A failed one can be sent again with Try again.',
      'Converting videos can use the video chip of an Intel processor (Quick Sync), several times faster. It needs /dev/dri passed to the container; Settings → Account → Video conversion shows which is used.',
    ],
  },
  {
    id: '2026-11-13-2',
    date: '13 November 2026',
    items: [
      'Big files: anything over 20 MB is uploaded in pieces with a progress bar (and a Cancel link), so large files no longer fail with “File could not be read”. Files up to 2 GB can be picked.',
      'Videos too big for Signal or WhatsApp (over about 95 MB) are made smaller on the server so they fit; the message box says so before you send. Other files that are too big say so straight away.',
    ],
  },
  {
    id: '2026-11-13',
    date: '13 November 2026',
    items: [
      'Large photos (over 4 MB, very large, or BMP) are made smaller before sending; the message box shows how much, and you can send the original as a file instead.',
      'iPhone photos (HEIC), TIFF and videos in other formats (iPhone HEVC, .mkv, .webm, .avi) are converted on the server so they can be sent and played.',
      'New player for voice messages and audio, like WhatsApp’s: picture, play button, the recording’s waveform (click to jump), time, and 1× / 1.5× / 2× speed. Only one plays at a time.',
      'WhatsApp: audio files you send (a recording, .m4a, .mp3) arrive as a voice message you can play, instead of a file to download. Text with it follows as its own message.',
      'Reply privately: on someone’s message in a group, the new button opens your one-to-one chat with them, replying to that message. On WhatsApp it’s a real private reply; on Signal the quote carries the text along. Private replies you get show which group they’re about; click to go there.',
      'Clicking a quote (or a search result) now briefly lights up the message it jumps to, once the scroll has landed, so you see straight away which one it is.',
      'Fixed: after the computer slept or the network changed, the page could stop showing new messages until you refreshed. It now notices within a minute (or as soon as you come back to the tab) and catches up by itself.',
    ],
  },
  {
    id: '2026-11-12',
    date: '12 November 2026',
    items: [
      'A yellow bar at the top tells you when Signal or WhatsApp can’t be reached (or WhatsApp needs linking again), in plain words. It goes away by itself once it’s back.',
      'Signal groups show who was added, removed or left, name and description changes and new admins as lines in the chat, like WhatsApp groups already did.',
      'GIFs open large when you click them, like photos (they keep looping there).',
      'WhatsApp: a reply to a photo without caption sometimes showed a long string of letters in the quote. It now shows “Photo” with the picture, also for replies you already had.',
      'Signal names keep their “tussenvoegsel”: Signal drops the middle name from your phone’s contacts (“Mary Ruijter”), so it’s filled in from their Signal profile or your WhatsApp contact (“Mary de Ruijter”).',
    ],
  },
  {
    id: '2026-11-11',
    date: '11 November 2026',
    items: [
      'After a longer restart (more than ten minutes), missed WhatsApp messages are now all fetched, not only the most recent ones.',
      'In busy groups, a message sent in the same second as someone else’s could be missing when scrolling back. Fixed.',
      'Export: photos from old WhatsApp history that were never downloaded are left out without bothering WhatsApp; a click next to the window no longer stops a running export.',
      'Export chats: ⋮ → Export chats (pick several) or chat info → Export chat. As a web page that looks like the chat, text (WhatsApp’s format), JSON and a spreadsheet, with photos and files if you like, in one ZIP.',
    ],
  },
  {
    id: '2026-11-10',
    date: '10 November 2026',
    items: [
      'WhatsApp: messages with a link preview no longer fail with “not implemented by WEBJS”; WhatsApp makes the preview itself.',
      'Editing a message (↑) and erasing everything, then Enter: deletes the message for everyone, after asking.',
      'Ctrl+F (⌘F on a Mac) searches the open chat, or the chat list when no chat is open. Esc clears, then closes; Ctrl+F again in the search box is the browser’s own find.',
      'Deleted messages can be seen again: click “This message was deleted” → Show, for what others delete on Signal and WhatsApp (from now on). Disappearing messages now say “This message disappeared” and can be opened the same way. What you delete yourself is gone.',
      'WhatsApp no longer makes chats you’ve already read unread again: old messages it hands over a second time stay read (on your phone too). “Mark as unread” works as before.',
      'Step through a chat’s photos and videos in the viewer: ← → keys, the ‹ › buttons, or swipe on a phone. Shows “3 of 12”; closing takes the chat to the photo you ended on.',
      'WhatsApp messages that came in while the app or WhatsApp was restarting are now fetched by themselves once WhatsApp is back.',
      'Check WhatsApp for missed messages: the ↻ button next to the chat filters (also in the ⋮ menu). Read or unread, as on your phone.',
    ],
  },
  {
    id: '2026-11-09',
    date: '9 November 2026',
    items: [
      'Two + buttons at the top of the chat list: one for a new Signal chat or group, one for WhatsApp.',
      'What’s new: this window, after every update. See it again any time under ⋮ → What’s new.',
      'Filter the chat list: All, Signal or WhatsApp, with the unread count for each. Your choice is remembered.',
      'Mark all as read, in the ⋮ menu: every chat on both networks at once.',
      'Edit history: click “edited” on a message to see its earlier versions (kept from now on, on both networks).',
      'Replies to a sticker or photo show it (a small picture and “Sticker” or “Photo”) instead of just “Attachment”. Also for replies you already had.',
      'Safer sign-in: the limit on wrong passwords can no longer be dodged.',
      'Steadier server: one slow browser tab or one unexpected error no longer affects everyone.',
    ],
  },
  {
    id: '2026-11-06',
    date: '6 November 2026',
    items: [
      'Groups on Signal and WhatsApp: make new groups, add and remove people, admins, who may send or edit, invite links, join requests, leaving.',
      'WhatsApp member labels next to names, on messages too. Older labels come in with the Android backup (“Import member labels only”).',
      'Settings is now a short list with a page per topic.',
      'The unread count shows inside the tab icon, like WhatsApp. Muted chats don’t count.',
      'Videos and photos sent in HD no longer show up twice.',
      'Mentions show the person’s name instead of a long number.',
    ],
  },
  {
    id: '2026-11-05-2',
    date: '5 November 2026',
    items: [
      'One sticker picker for every chat, and a sticker manager to make your own packs from WhatsApp stickers.',
      'Notifications show the chat’s picture.',
      'WhatsApp: online and last seen, your WhatsApp profile, adding contacts, archive sync with your phone.',
      'Replies to old WhatsApp messages work (as a quote when WhatsApp no longer has the original).',
      'Go to date: jump to any day in a chat.',
    ],
  },
  {
    id: '2026-11-05',
    date: '5 November 2026',
    items: [
      'WhatsApp next to Signal, in one list.',
      'Full WhatsApp history from an Android backup, with photos from the phone’s media folder.',
      '“Recording audio…”, mark as unread, call lines, number check, pinned chats from your phone, view-once, forwarding, blocking.',
      'Emoji styles to choose from, and your most-used emoji first.',
    ],
  },
  {
    id: '2026-11-03',
    date: '3 November 2026',
    items: [
      'The first version: Signal in the browser, with stickers, GIFs, reactions, editing, disappearing messages, polls, formatting, link previews, mentions and search.',
    ],
  },
];

const SEEN_KEY = 'sw-changelog-seen';

/** Entries this browser hasn't seen. A browser that has never seen any starts at the newest (no history dump). */
export function unseenChanges(): ChangelogEntry[] {
  let seen: string | null = null;
  try {
    seen = localStorage.getItem(SEEN_KEY);
  } catch {
    return [];
  }
  if (!seen) {
    markChangesSeen();
    return [];
  }
  // Newest first: everything above the one last seen. (Not by comparing ids as text: "13-10" sorts
  // before "13-9", which showed the window on every visit.) An id that's no longer listed: by its date.
  const at = CHANGELOG.findIndex((e) => e.id === seen);
  if (at >= 0) return CHANGELOG.slice(0, at);
  return CHANGELOG.filter((e) => e.id.slice(0, 10) > seen!.slice(0, 10));
}

export function markChangesSeen() {
  try {
    if (CHANGELOG[0]) localStorage.setItem(SEEN_KEY, CHANGELOG[0].id);
  } catch {
    /* private window: shown again next time, that's fine */
  }
}
