# How Messenger Web works

One container (`signal-web` on Unraid) that puts Signal and WhatsApp in one web app. It doesn't speak
either protocol itself; it drives two other containers:

```
 browser ──HTTPS/JSON + Server-Sent Events──▶ Messenger Web (Node 22, this repo) ──▶ SQLite (DATA_DIR)
                                                   │                    │
                                   REST + websocket│                    │REST + websocket
                                                   ▼                    ▼
                                signal-cli-rest-api (Signal)      WAHA (WhatsApp): GOWS engine, or
                                bbernhard, json-rpc mode          WEBJS (WhatsApp Web in Chrome)
```

- **Server** (`server/src`, TypeScript, no runtime dependencies: node:sqlite, built-in fetch/WebSocket).
  Everything is stored locally, so history stays when the other containers are recreated.
- **Web** (`web/src`, React 19, bundled by esbuild into `web/dist`, served by the server).
- **Live updates**: the server pushes events to every open tab over `GET /api/events` (Server-Sent
  Events). On every (re)connect the browser reloads the chat list and its open chats, so a dropped
  connection never loses anything.

## A message coming in

1. **Signal**: signal.ts holds a websocket to signal-cli-rest-api; each envelope goes to
   ingest.ts → `insertMessage` (store.ts) → `broadcast({type:'message'})`.
2. **WhatsApp**: whatsapp.ts holds WAHA's event websocket; events are handled one at a time in
   `handleEvent` → `ingestMessage` → store → broadcast. The history import uses the same
   `ingestMessage`, guarded by a per-message lock so the two never store a message twice.
3. The browser's store (web/src/store.ts) applies the event; React re-renders.

## A message going out

1. The browser posts to `/api/conversations/:id/send` (routes.ts).
2. The server stores it as `pending` right away (`queueOutgoing`) and answers, so it shows at once.
3. In the background it's delivered: Signal through signal-api.ts, WhatsApp through `deliverWa`. The
   message's status follows (sent → delivered → read) from receipts/acks.

## Identities

| What | Signal | WhatsApp |
|---|---|---|
| Person ("key") | uuid, or `+number` when that's all we know | `wa:<jid>`: `316…@c.us` (number) or `…@lid` (privacy id) |
| You | `self` | `self` |
| Chat | `conversations.peer_uuid/peer_number`, groups `group_id` | `conversations.wa_id` (`…@c.us`, `…@lid`, `…@g.us`) |
| Message | `sent_ts` (Signal's identity on the wire) | `ext_id` = `true|false_<chat>_<RAW>[_<author>]`, `ext_raw` = RAW |

WhatsApp mixes number ids and privacy ids for the same person. `resolve()` turns a privacy id into a
number when that's known; links are remembered in kv (`lid:<lid>` → number, `lidof:<number>` → lid)
and come from WAHA, from the Android backup (`jid_map`) and from looking up group members.

## Data

The schema is `MIGRATIONS` in server/src/db.ts, with a comment on every table and column. Main tables:
`conversations`, `messages`, `message_receipts` (per-recipient ticks), `contacts` (Signal),
`wa_contacts`, `wa_media` (WhatsApp history files not downloaded yet), `message_edits` (earlier
versions of edited messages, saved in `updateMessage` whenever text changes as an edit), `deleted_messages`
(what someone else deleted, or a disappearing message whose timer ran out; saved in
`deleteMessageContent`, shown when the message is clicked; your own deletions aren't kept), `sessions`, and `kv`.

### kv keys

Small settings, caches and one-off flags. `<x>` is a variable part.

| Key | What it holds |
|---|---|
| `setting:<name>` | a setting changed in the app (settings.ts; the environment gives defaults) |
| `self_number`, `self_uuid`, `self_profile` | your Signal account |
| `wa_me` | your WhatsApp id |
| `emoji_usage` | how often you use each emoji (shared by all browsers) |
| `avatar_rev:<id>`, `wa_avatar_rev:<jid>` | bumped when a picture changes, so browsers reload it |
| `lid:<lid>`, `lidof:<number>` | WhatsApp privacy id ↔ number links (`''` = asked, none; asked again after a day, `lidtry:<lid>` = when) |
| `editts:<conversation>:<ts>` | Signal: an edit's own timestamp → message id (later edits, reactions and replies point at the newest version; `findMessage` looks here too) |
| `wa_pin:`, `wa_mute:`, `wa_arch:`, `wa_unread:<jid>` | last state seen on the phone, to sync only changes |
| `wa_history_v2`, `wa_hist_complete:<jid>` | history import progress |
| `wa_read_at:<convId>` | when you last read a WhatsApp chat (here, or the phone said 0 unread); messages sent before it come in as read |
| `wa_last_event_at` | when WhatsApp events last came in (catch-up after a restart starts there) |
| `waquote:<msgId>` | which id spelling WhatsApp Web accepts for replying to a message |
| `waalias:<raw>` | an HD copy's raw id → the message row it was merged into |
| `wahd_wait:<raw>` | an HD copy that arrived before its original |
| `wapin:<raw>` | a WhatsApp "pinned a message" notice already handled (pins.ts; repeats are skipped) |
| `gset:<convId>` | group settings as last seen (who may send/edit/add, approval) |
| `glabels:<convId>`, `glabels_bk:<convId>`, `glabels_ev:<convId>` | member labels: shown / from the backup / from live changes |
| `sgedit:`, `sglink:`, `sglink_want:<convId>` | Signal group settings the API doesn't report correctly |
| `local_sticker_packs` | packs from the sticker manager (the sticker library itself is the `sticker_lib` table; `wa_stickers` was its old 500-sticker list, read once by `migrateStickerLib`, flag `sticker_lib_v1`) |
| `hidden_sticker_packs` | Signal pack ids hidden in the sticker manager (still installed in Signal): left out of the picker, its search and ⭐ (`/api/stickers` marks them `hidden`) |
| `*_v1`, `*_v2` (e.g. `wa_dupes_v1`, `wa_hd_pairs_v2`, `wa_mention_lids_v1`) | one-off clean-ups done; bump the version to run one again |

## What other people send can't be trusted

Messages are end-to-end encrypted, so Signal and WhatsApp can't check their contents: this app has to.
- **Edits, HD copies, motion videos** count only from the sender of the message they're about, in the same chat
  (`applyEdit`; `fromSameSender` in whatsapp.ts). A privacy id and a number we can't match get the benefit of the doubt.
- **Deletions**: content is really erased only when you delete your own message; anything else keeps a copy.
- **Times** (`validTime`): impossible or more than a day ahead becomes the time of arrival.
- **Text**: parsing must stay fast for any 64,000 characters (it runs on the only thread): e2e96 times it.
- **Downloads** go through `saveDownload` (keeps `KEEP_FREE_MB` free, cleans up).
- **Requests**: `fromElsewhere` (http.ts) refuses other sites; the page sends `x-messenger`.

## WAHA engines (WEBJS and GOWS)

GOWS is the recommended default (README, docker-compose.yml, Unraid template). The mock and the tests
answer like GOWS too; `MOCK_WA_ENGINE=WEBJS` switches (tests/README.md, "Two engines").

The app works with either; it asks WAHA which one runs (`state.engine`, from the session) and adapts:

- **Messages**: the top-level fields are the same; `_data` differs (WEBJS: whatsapp-web.js's message;
  GOWS: whatsmeow's `{Info, Message}` with the protobuf message in Go field names). `wamsg.ts` reads both
  into one shape (`waFacts`): type, media details, mentions, forwarded, view-once, pin notices, HD copies,
  and (GOWS) the number behind a privacy id. Read message details through it, not `_data`.
- **Motion photos**: the photo, then a short video linked to it (`messageAssociation` MOTION_PHOTO = 12; the
  video has `motionPhotoPresentationOffsetMS`). The video is added to the photo's attachments with `motion: true`
  (shown as "▶ Motion" on the photo, left out of the media list). A video that comes first is stored as is
  (kv `wamotion_wait:<photo>`) and moved into the photo when it arrives. One-off `joinStoredMotionPhotos` (kv
  `wa_motion_v2`, tried again on up to three starts while WhatsApp doesn't answer for some, `wa_motion_tries`) joins recent pairs stored before, when WhatsApp confirms the link.
- **Reads on the phone (GOWS)**: only as raw `engine.event`s: `events.Receipt` from you (`IsFromMe`) of type `read`
  (`read-self` when read receipts are off; `played`/`played-self` for voice notes): messages read on one of
  your devices and `events.MarkChatAsRead` (whole chat; `read: false` = marked unread). After
  WhatsApp's connection was down they come again with `FromFullSync`: applied only up to
  `Action.messageRange.lastMessageTimestamp`, never "up to now". GOWS's chat list has no unread counts, so
  there's nothing to compare against afterwards; opening a chat with nothing unread counts as reading it (`/open`). Chats are often named by privacy id; one WAHA couldn't place
  is asked about again (at most every 10 minutes), and an unmatched one is logged once.
- **Which chat**: WEBJS puts the chat in `to` for your own messages and in `from` otherwise; GOWS always puts
  the chat in `from`, and in groups puts the sender in `to`/`participant` (you, for your own; null in
  one-to-one chats). Use `chatOf(m)` (whatsapp.ts), never `fromMe ? to : from`. GOWS group message ids end
  with the sender, also your own. Before this was known, own messages sent from the phone landed in
  "Message yourself": `repairGowsSelfChat` moves them back once (kv `wa_gows_self_fix_v1`, real chat from
  the id), then 14 days are fetched again once (kv `wa_gows_own_refetch_v1`).
- **Events**: GOWS has no `engine.event` worth listening to (every raw event) and no `chat.archive`, so
  they're only subscribed on WEBJS. GOWS has no group notice messages (`gp2`): its `group.v2.*` events carry
  whatsmeow's GroupInfo in `_data` (who did it, Join/Leave/Promote/Demote, Name, Topic …), which
  `gowsGroupNotice` turns into lines. A call that ends unanswered is `call.rejected` with a `Reason`: missed.
- **What GOWS can't do** (`featuresFor`, sent to the web app as `features`): pin messages, archive on the
  phone (archiving stays local), contacts' "about", block. Its chat list has no unread counts, mutes, pins or
  archive flags, so nothing of that is copied from the phone.
- Switching engines needs linking again (a QR code); the stored messages stay (same WhatsApp ids).

## Signal: sending

Every `/v2/send` carries `notify_self: false` (signal-api.ts). Left out, signal-cli-rest-api turns it on
("backwards compatibility"), also for groups, and your own phone then gets each group message as an
incoming one from yourself instead of the "sent from another device" copy.

**File names matter**: signal-cli ignores the type we give a file. It goes by the name's ending, else by the
first bytes, and then takes WebP for a WAV sound (both start with `RIFF`): a sticker sent as `file` became a
voice message. `sendName` (attachments.ts) always adds an ending. From 0.102 names with a space, bracket or
accent must be in quotes or the send is refused; `sendV2` (signal-api.ts) adds them once the API complains.
The Signal mock copies both.

## Sticker search words and look-alikes

`sticker_tags` (key as in `sticker_use`: `loc:<hash>` or `sig:<pack>:<id>`) holds search words: typed in
the picker's ⋯ → "Search words…" (`learned = 0`), or learned: sending a sticker you found by searching
calls `/api/stickers/learn` with the search (`learned = 1`, `uses` counts). `/api/stickers/search` puts
tag matches first (yours weigh 3×, learned 1–2× by uses), then pack names and text. Signal pack stickers
can have words too (hidden packs are skipped). The picker's "Remove from stickers" is the sticker
manager's forget; "Undo" is `/api/stickers/restore`. Stickers in a chat get a ☆ in the hover toolbar:
`GET /api/messages/:id/sticker` gives the sticker's key (adding a WhatsApp one to the library if needed)
and whether it's a favourite; favouriting a forgotten `loc:` sticker un-forgets it.

Look-alikes: the background worker also takes each sticker's fingerprint (`sticker_lib.look`: a 64-bit
difference hash of 9×9 pixels over white + average colour, via ffmpeg; '' when unreadable) once text and pictures are done; it runs
even without OCR or a picture model. `lookAlikeGroups()` joins stickers within 5 bits and a small colour
difference (flat pictures left out); Settings → Stickers shows the count. Nothing is merged or removed:
the groups are for the sorting game.

The sorting game (`stickersort.ts`, web `StickerSorter.tsx`, opened from the sticker manager or Settings
→ Stickers): "keep or throw away" goes through undecided library stickers newest first
(`sticker_lib.kept_at` null; stickers in your own packs count as kept); throwing away is the sticker
manager's forget, keeping sets `kept_at` on every copy. "Look-alikes" shows `lookAlikeGroups()`: keeping
one forgets the rest and moves their `sticker_tags` and `sticker_use` to it; "not the same" stores the
group in kv `lookalike_ok`. Undo: `/api/stickers/sort/undo`, `/api/stickers/lookalikes/undo`.

## Sticker search (OCR)

The text in library stickers is read once, in the background (newest first, ~0.5 s each on a 10th-gen
i5, two threads, a short pause between stickers), into `sticker_lib.ocr_text`; copies share it (hash).
`ocr.ts` runs PP-OCRv5 through `onnxruntime-node`, which, with the models, is only in the Docker image
(fetched in the Dockerfile's `ocr` stage, checksums from RapidOCR's default_models.yaml): outside Docker
there's no OCR and search uses names/emoji only. Animated WebP: ffmpeg 7.1 can't read it, `webpmux`
takes the first frame. The image test (`tests/docker-smoke.sh`) reads generated stickers with the real
models; e2e tests use `STICKER_OCR=fake`. Signal stickers are searched in the browser (emoji, pack name).

**Picture search** (optional): the models are downloaded from Settings → Stickers (models.ts; Compact
~228 MB or Full ~894 MB, into DATA_DIR/models, checked against fixed SHA-256/Git SHA-1 values), not
carried in the image. clip.ts: OpenAI CLIP ViT-B/32's picture model (Xenova's ONNX) and
sentence-transformers' multilingual text model (DistilBERT → mean → 2_Dense to 512), so Dutch searches
land near the right pictures. The same background worker as the OCR takes turns with it; each sticker's
512 numbers go in `sticker_lib.clip` with the model id (`clip_model`), so switching models redoes them.
Results whose score is within 0.06 of the best (and ≥ 0.18) show as "Looks like" (CLIP_SPREAD,
CLIP_MIN_SCORE). Tests: `STICKER_CLIP=fake` + MODELS_TEST/MODELS_BASE_URL (tiny files from a local
server); the image test downloads the real Compact model and checks a Dutch and an English search.

## Things that bit us (keep in mind)

- **WEBJS is WhatsApp Web in a browser.** Heavy calls (getChats, looking up many messages) make it
  unresponsive for minutes. Never loop over many WAHA calls at once: few, one at a time, with pauses.
- **Events only flow while both WAHA and this app run.** Anything that arrives during a restart never
  comes as an event; `catchUpWa` fetches it: one chat list call, then each chat active since the
  interruption, back to that moment, filling holes too. "Since when" (`missedSince`) is noted the moment
  the stream is interrupted (start-up from kv `wa_last_event_at`, the session stopping, the websocket
  closing), not when the catch-up runs: by then new events have moved "last event" on. The ↻ button
  looks back a week.
- **Two people can send in the same instant** (WhatsApp counts in seconds; only chat + time + author is
  unique). Pages of messages are cut by time, so `listMessages*` always include every message of the
  moment at the cut-off (`withTies`).
- **WhatsApp Web hands over old messages again** as new, or counts read ones as unread. Anything sent
  more than 2 minutes before you last read that chat (`wa_read_at:`) is stored read and WhatsApp is told.
- **Signal group changes don't say what changed**: only an UPDATE message from whoever did it. The
  sender is remembered (`groupActors` in ingest.ts), the group is fetched again, and
  `noteSignalGroupChanges` writes the lines from the difference. WhatsApp sends each change itself
  (`groupNotice`).
- **Signal drops the middle-name field** of your phone's contacts, where Dutch tussenvoegsels often are
  ("Mary de Ruijter" → "Mary Ruijter"). `contactName` fills in words missing *in the middle* from the
  Signal profile or the WhatsApp contact with the same number (`fullerName`).
- **Private replies** quote a group message from a one-to-one chat: the quote has `chat` (the group's
  conversation id), set by `quoteFor` when sending and found by id (WhatsApp) or time + author (Signal,
  `findQuotedElsewhere`) when receiving. WhatsApp links it by the group message's id; Signal has no
  private replies, but its quotes carry their text, so it shows as a normal quote.
- **Replies** only link when WhatsApp Web has the quoted message; otherwise they go as a text quote.
- **HD photos/videos** arrive as two messages; the second has `associationType: *_DUAL_UPLOAD` and
  `parentMsgKey`. They're shown as one.
- **Member labels** only exist in WhatsApp Web for labels set after WAHA was linked. Older ones come
  from the Android backup (`group_participant_user.label`).
- **Mentions** may name someone by privacy id, of any length (14 digits is common).
- **Custom link previews** (`/api/send/link-custom-preview`) aren't implemented on WEBJS: on that error the
  message goes as text with WhatsApp's own preview, and kv `wa_no_custom_preview:<engine>` skips the attempt from then on (GOWS can). Same for native
  forwards (`wa_no_forward:<engine>`).
- **GIFs**: WhatsApp has no GIF files, only silent videos marked `gifPlayback`; a `.gif` through `sendFile` arrives
  as a document. An animated GIF goes to `sendVideo` with `mimetype: image/gif` and `convert: true`: WAHA makes the
  MP4 and GOWS sets the mark because of that mimetype (WEBJS doesn't: an ordinary video). Needs WAHA 2026.5.1 or
  newer to play on Android. If WAHA refuses, it goes as a file. Still GIFs always go as a file.
  Signal gets the `.gif` itself: signal-cli can't mark a video as a GIF.
  "Copy image" in a browser copies a GIF's first frame as PNG plus HTML with its address: on paste the server
  fetches the real one (`POST /api/fetch-gif`, linkpreview.ts, public addresses only).
- **Sending video** needs WAHA's Chrome image (`devlikeapro/waha:chrome`); Chromium lacks the codecs.
- **A live connection can die silently** (sleep, network change, a proxy): the browser keeps waiting and
  shows nothing new. The server sends `{type:'ping'}` every 25 s; the page reconnects (and resyncs) after
  60 s of silence, on coming back to the tab, or when the network returns (App.tsx `useLiveEvents`).
- **Files the networks can't take**: large photos are made smaller in the browser before upload
  (web/src/shrink.ts, with a note in the message box); what the browser can't read or convert (HEIC, TIFF,
  video other than MP4/H.264) is converted by ffmpeg on the server just before sending (convert.ts,
  `makeSendable` in routes.ts). Audio to WhatsApp goes as a voice message, converted by WAHA.
- **WhatsApp messages that stop coming in live**: WAHA's WEBJS engine can stop passing new messages on
  while its connection and session look fine. `watchLive()` (every 3 min, `WAHA_WATCH_MS`) asks for the
  newest message of the 3 most active chats; the chat list `syncMutes()` fetches every 15 minutes is
  compared too. A message WAHA has had for over a minute that isn't here: a catch-up from then, a fresh
  event connection (`reconnectWs`, not waiting for the old one to close); missing again before anything
  came in live: the session in WAHA is restarted (at most once an hour). Kinds that aren't stored are
  remembered (`notMissed`) so they don't trigger again. Log: "didn't come in live".
- **No jumping while a chat opens**: every photo and video carries its width and height (from Signal or
  WhatsApp, else read from the file by mediasize.ts: when it arrives, after sending, and once in the
  background for older messages, `media_sizes_upto` in kv). The web app gives each its final space from
  that (`shapeOf`, `LazyVideo` in Chat.tsx); videos load only when scrolled near.
- **Thumbnails**: the chat, quotes, reply bar and media overview show `/api/attachments/:id/thumb?kind=`
  (thumbs.ts: a photo ≤ 720 px wide turned by EXIF, or a video's still; DATA_DIR/thumbs, safe to delete),
  never the original; the viewer, downloads and forwarding use the original. Each photo/video also
  carries `tiny` (a blurred 24 px JPEG, or WhatsApp's own preview for files not downloaded yet), shown
  behind it while it loads. Made when a message is stored or its file arrives (`storeHooks.mediaAdded`),
  and once for the newest 2000 media messages; older ones when first shown (served the original that
  once, not cached).
- **Big files** (over 20 MB) are uploaded in pieces first (server/src/uploads.ts, `uploadInPieces` in
  web/src/api.ts), so a proxy's upload limit doesn't matter, then sent as `{upload: id}`. Their base64 is
  only made in `makeSendable` (an empty entry = "read the stored file"), after videos over
  `SEND_LIMIT_MB` (95; WhatsApp `WA_SEND_LIMIT_MB`, 36, because WAHA refuses requests over 50 MB) are
  made smaller by ffmpeg to fit. Other files over that limit can't be sent: the message box says so
  before you try. Video is encoded on Intel's video chip (VAAPI) when /dev/dri is in the container, with
  the processor (libx264) as fallback (`encodeVideo` in convert.ts).
- **Browsers allow ~6 connections per site.** Nothing may hold a request open: pictures and files that
  aren't ready answer at once (404 + retry) and are fetched in the background.
- **Signal's REST API** can't upload sticker packs, join groups by link, make a new invite link or remove
  a group picture, and reports "who may edit group info" wrongly.
- **One-off fixes** run at start-up or after connecting, each behind a kv flag. If a first version
  marked itself done too early, bump the flag's version.

## Debugging on the server

**Slowness**: `docker logs -t signal-web 2>&1 | grep "slow:\|browser: opening"`. The server logs answers
that should be quick but took over a second (http.ts `QUICK`), and moments it was too busy to answer
anything (index.ts). The web app reports a chat that took over 1.5 s to open, with the time split into
waiting for a free connection, server, download and drawing (Chat.tsx `reportSlowOpen`).

The app's data is in the container at `/data` (`signal-web.db`, `attachments/`, `avatars/`,
`whatsapp-backup/`). Read-only queries can be run without stopping anything:

```bash
docker exec signal-web node --no-warnings -e '
const { DatabaseSync } = require("node:sqlite");
const db = new DatabaseSync("/data/signal-web.db", { readOnly: true });
console.log(db.prepare("SELECT id, network, kind, group_name FROM conversations LIMIT 5").all());'
```

The container's environment has `WAHA_URL` and `WAHA_API_KEY`, so WAHA can be asked from inside it
(`fetch(process.env.WAHA_URL + "/api/default/…", {headers: {"X-Api-Key": process.env.WAHA_API_KEY}})`)
without anyone typing the key. Never ask for keys or passwords in chat.
