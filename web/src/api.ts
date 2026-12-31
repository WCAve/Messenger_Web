/**
 * Every call to the server, typed. `call()` does JSON over fetch with the session cookie; a 401
 * anywhere sends the app back to the login screen (onUnauthorized). Big uploads (Android backups) go
 * through uploadBackup (XMLHttpRequest, for progress); big files to send through uploadInPieces. Server routes: server/src/routes.ts and
 * groups.ts.
 */
import type { Attachment, BackupFile, GroupAction, GroupDetails, LinkPreview, MediaItem, ModelsInfo, Network, SortCard, StickerSearch, StickerTag, TopStickers, WaContact, WaState } from './types';
import type { Conversation, ConversationInfo, DirectoryContact, LocalStickers, Message, Pin, Recipient, SearchResult, SignalState, StickerPack, StyleRange } from './types';

/** Text for sending: U+FFFC where each mention goes, plus style and mention ranges. */
export interface RichText {
  text: string;
  styles?: StyleRange[];
  mentions?: { start: number; length: number; key: string }[];
}

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

/** Fired when the server says our session is gone. */
export const onUnauthorized = new EventTarget();

async function call<T>(method: string, url: string, body?: unknown, timeoutMs?: number): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: { 'x-messenger': '1', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, // x-messenger: from this page, not another site
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && url !== '/api/login') onUnauthorized.dispatchEvent(new Event('unauthorized'));
    throw new ApiError(data.error ?? `Request failed (${res.status})`, res.status);
  }
  return data as T;
}

export const api = {
  session: () => call<{ authenticated: boolean }>('GET', '/api/session'),
  login: (password: string) => call<{ ok: true }>('POST', '/api/login', { password }),
  logout: () => call<{ ok: true }>('POST', '/api/logout'),
  state: () => call<SignalState>('GET', '/api/state'),
  conversations: () => call<Conversation[]>('GET', '/api/conversations'),
  conversation: (id: number) => call<Conversation>('GET', `/api/conversations/${id}`),
  info: (id: number) => call<ConversationInfo>('GET', `/api/conversations/${id}/info`),
  messageInfo: (id: number) => call<{ message: Message; recipients: Recipient[] }>('GET', `/api/messages/${id}/info`),
  config: () => call<{ giphyApiKey: string | null; giphyRating: string }>('GET', '/api/config'),
  startChat: (b: { number?: string; uuid?: string; network?: 'whatsapp'; jid?: string }) => call<Conversation>('POST', '/api/conversations', b),
  directory: () =>
    call<{ contacts: DirectoryContact[]; groups: { id: number; title: string; network: 'signal' | 'whatsapp' }[]; waContacts: WaContact[] }>('GET', '/api/directory'),
  /** The moving GIF at a web address (base64), for a picture copied from a page; `still` = it doesn't move. */
  fetchGif: (url: string) => call<{ gif?: string | null; still?: true }>('POST', '/api/fetch-gif', { url }, 25_000),
  whatsapp: () => call<WaState>('GET', '/api/whatsapp'),
  whatsappLogout: () => call<WaState>('POST', '/api/whatsapp/logout'),
  whatsappRestart: () => call<WaState>('POST', '/api/whatsapp/restart'),
  fetchAttachment: (id: string) => call<{ ready?: true; queued?: true }>('POST', `/api/attachments/${encodeURIComponent(id)}/fetch`),
  messageNearDate: (id: number, ts?: number) =>
    call<{ sentAt: number | null; first: number | null; last: number | null }>('GET', `/api/conversations/${id}/date${ts !== undefined ? `?ts=${ts}` : ''}`),
  replyable: (messageId: number) => call<{ linkable: boolean }>('GET', `/api/messages/${messageId}/replyable`),
  backupInfo: () => call<{ file: BackupFile | null; folder: string; mediaWaiting: number }>('GET', '/api/whatsapp/backup'),
  backupImport: (key?: string, labelsOnly = false) => call<{ started: true }>('POST', '/api/whatsapp/backup/import', { ...(key ? { key } : {}), ...(labelsOnly ? { labelsOnly } : {}) }),
  backupMedia: () => call<{ started: true }>('POST', '/api/whatsapp/backup/media'),
  backupCancel: () => call<{ ok: true }>('POST', '/api/whatsapp/backup/cancel'),
  whatsappImportCancel: () => call<{ ok: true }>('POST', '/api/whatsapp/import/cancel'),
  whatsappCatchUp: () => call<{ started: true }>('POST', '/api/whatsapp/catch-up'),
  whatsappImport: () => call<{ started: true }>('POST', '/api/whatsapp/import'),
  whatsappRefresh: () => call<{ ok: true }>('POST', '/api/whatsapp/refresh'),
  refreshDirectory: () => call<{ contacts: DirectoryContact[]; groups: { id: number; title: string }[] }>('POST', '/api/directory/refresh'),
  messages: (id: number, before?: number, limit = 50) =>
    call<Message[]>('GET', `/api/conversations/${id}/messages?limit=${limit}${before ? `&before=${before}` : ''}`),
  messagesAfter: (id: number, after: number, limit = 50) => call<Message[]>('GET', `/api/conversations/${id}/messages?limit=${limit}&after=${after}`),
  conversationMedia: (id: number, q: { around?: number; attachment?: string; offset?: number; limit?: number }) =>
    call<{ total: number; offset: number; index: number | null; items: MediaItem[] }>(
      'GET',
      `/api/conversations/${id}/media?${new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]))}`,
    ),
  messagesAround: (id: number, ts: number, limit = 60) =>
    call<{ messages: Message[]; hasOlder: boolean; hasNewer: boolean }>('GET', `/api/conversations/${id}/messages?limit=${limit}&around=${ts}`),
  search: (q: string, conversationId?: number) =>
    call<{ results: SearchResult[] }>('GET', `/api/search?q=${encodeURIComponent(q)}${conversationId ? `&conversationId=${conversationId}` : ''}`),
  linkPreview: (url: string) =>
    call<{ preview: { url: string; title: string; description: string | null; image: string | null } | null }>('GET', `/api/link-preview?url=${encodeURIComponent(url)}`),
  forward: (id: number, conversationIds: number[]) => call<{ messages: Message[] }>('POST', `/api/messages/${id}/forward`, { conversationIds }),
  shareContact: (id: number, b: { name: string; number: string }) => call<Message>('POST', `/api/conversations/${id}/contact`, b),
  createPoll: (id: number, b: { question: string; options: string[]; multiple: boolean }) => call<Message>('POST', `/api/conversations/${id}/polls`, b),
  vote: (id: number, options: number[]) => call<Message>('POST', `/api/messages/${id}/vote`, { options }),
  closePoll: (id: number) => call<Message>('DELETE', `/api/messages/${id}/poll`),
  pinnedOrder: (ids: number[]) => call<{ conversations: Conversation[] }>('POST', '/api/pinned/order', { ids }),
  setFlags: (id: number, f: { pinned?: boolean; archived?: boolean; mutedUntil?: number }) => call<Conversation>('POST', `/api/conversations/${id}/flags`, f),
  quickReactions: () => call<{ mostUsed: boolean; list: string[] }>('GET', '/api/reactions/quick'),
  emojiUsage: () => call<{ usage: Record<string, { score: number; alias?: string }> }>('GET', '/api/emoji/usage'),
  emojiAlias: (emoji: string, code: string) => call<{ ok: true }>('POST', '/api/emoji/alias', { emoji, code }),
  setTimer: (id: number, seconds: number) => call<Conversation>('POST', `/api/conversations/${id}/timer`, { seconds }),
  profile: () => call<Profile>('GET', '/api/profile'),
  updateProfile: (b: { givenName: string; about: string; avatar?: string | null }) => call<Profile>('POST', '/api/profile', b),
  setGroupAvatar: (id: number, avatar: string | null) => call<Conversation>('POST', `/api/conversations/${id}/group/picture`, { avatar }),
  group: (id: number) => call<GroupDetails>('GET', `/api/conversations/${id}/group`),
  groupAction: (id: number, a: GroupAction) => call<{ conversation: Conversation; details: GroupDetails | null }>('POST', `/api/conversations/${id}/group`, a),
  createGroup: (b: { network: Network; name: string; members: string[]; avatar?: string; description?: string }) => call<Conversation>('POST', '/api/groups', b),
  joinInfo: (link: string) =>
    call<{ name: string; description: string | null; size: number | null; approval: boolean; already: boolean }>('GET', `/api/groups/join-info?link=${encodeURIComponent(link)}`),
  joinGroup: (link: string) => call<{ conversation: Conversation | null }>('POST', '/api/groups/join', { link }),
  settings: () => call<ServerSettings>('GET', '/api/settings'),
  updateSettings: (patch: Partial<Pick<ServerSettings, 'sendReadReceipts' | 'sendTypingIndicators' | 'sendLinkPreviews' | 'waHistoryChats' | 'waHistoryMessages' | 'waNativeForward' | 'waHistoryMedia' | 'waShowOnline' | 'quickReactionsMostUsed'>>) =>
    call<ServerSettings>('POST', '/api/settings', patch),
  logoutAll: () => call<{ ok: true }>('POST', '/api/logout-all'),
  stickers: () => call<{ packs: StickerPack[]; local: LocalStickers }>('GET', '/api/stickers'),
  stickersTop: () => call<TopStickers>('GET', '/api/stickers/top'),
  models: () => call<ModelsInfo>('GET', '/api/models'),
  downloadModel: (id: string) => call<ModelsInfo>('POST', `/api/models/${encodeURIComponent(id)}/download`),
  cancelModelDownload: () => call<ModelsInfo>('POST', '/api/models/cancel'),
  removeModel: () => call<ModelsInfo>('DELETE', '/api/models'),
  searchStickers: (q: string) => call<StickerSearch>('GET', `/api/stickers/search?q=${encodeURIComponent(q)}`),
  messageSticker: (id: number) => call<{ key: string; favorite: boolean }>('GET', `/api/messages/${id}/sticker`),
  stickerFavorite: (key: string, on: boolean) => call<TopStickers>('POST', '/api/stickers/favorite', { key, on }),
  createStickerPack: (title: string, ids: string[]) => call<LocalStickers>('POST', '/api/stickers/local', { title, ids }),
  updateStickerPack: (id: string, patch: { title?: string; add?: string[]; remove?: string[]; order?: string[] }) => call<LocalStickers>('POST', `/api/stickers/local/${encodeURIComponent(id)}`, patch),
  deleteStickerPack: (id: string) => call<LocalStickers>('DELETE', `/api/stickers/local/${encodeURIComponent(id)}`),
  sortNext: (exclude: string[]) => call<{ cards: SortCard[]; left: number; total: number }>('POST', '/api/stickers/sort/next', { exclude }),
  sortDecide: (id: string, keep: boolean, tags?: string[]) => call<{ ok: true }>('POST', '/api/stickers/sort', { id, keep, tags }),
  sortUndo: (ids: string[]) => call<{ ok: true }>('POST', '/api/stickers/sort/undo', { ids }),
  lookAlikes: () => call<{ groups: SortCard[][]; left: number }>('GET', '/api/stickers/lookalikes'),
  decideLookAlikes: (ids: string[], keep: string[]) => call<{ thrown: string[] }>('POST', '/api/stickers/lookalikes', { ids, keep }),
  undoLookAlikesOk: (ids: string[]) => call<{ ok: true }>('POST', '/api/stickers/lookalikes/undo', { ids }),
  restoreStickers: (ids: string[]) => call<{ ok: true }>('POST', '/api/stickers/restore', { ids }),
  stickerTags: (key: string) => call<{ tags: StickerTag[] }>('GET', `/api/stickers/tags?key=${encodeURIComponent(key)}`),
  setStickerTags: (key: string, tags: StickerTag[]) => call<{ tags: StickerTag[] }>('POST', '/api/stickers/tags', { key, tags }),
  learnSticker: (key: string, q: string) => call<{ ok: true }>('POST', '/api/stickers/learn', { key, q }),
  forgetStickers: (ids: string[]) => call<LocalStickers>('POST', '/api/stickers/forget', { ids }),
  addStickerImages: (images: string[], packId?: string) => call<LocalStickers>('POST', '/api/stickers/images', { images, packId }),
  sendLocalSticker: (id: number, stickerId: string, quoteId?: number) => call<Message>('POST', `/api/conversations/${id}/local-sticker`, { id: stickerId, quoteId }),
  hideStickerPack: (packId: string, hidden: boolean) => call<{ packs: StickerPack[] }>('POST', `/api/stickers/packs/${packId}/hidden`, { hidden }),
  addStickerPack: (link: string) => call<{ packs: StickerPack[] }>('POST', '/api/stickers/packs', { link }),
  send: (
    id: number,
    b: RichText & { quoteId?: number; previewUrl?: string; attachments?: ({ name: string; type: string; data: string; voiceNote?: boolean } | { name: string; type: string; upload: string; voiceNote?: boolean })[]; sticker?: { packId: string; stickerId: number } },
  ) =>
    call<Message>('POST', `/api/conversations/${id}/messages`, b),
  clientLog: (message: string) => call<{ ok: true }>('POST', '/api/client-log', { message }),
  uploadLimits: () => call<UploadLimits>('GET', '/api/uploads/limits'),
  edit: (id: number, b: RichText) => call<Message>('POST', `/api/messages/${id}/edit`, b),
  retry: (id: number) => call<Message>('POST', `/api/messages/${id}/retry`),
  pins: (conversationId: number) => call<Pin[]>('GET', `/api/conversations/${conversationId}/pins`),
  pin: (id: number, duration: number) => call<Pin[]>('POST', `/api/messages/${id}/pin`, { duration }),
  unpin: (id: number) => call<Pin[]>('DELETE', `/api/messages/${id}/pin`),
  react: (id: number, emoji: string) => call<Message>('POST', `/api/messages/${id}/reactions`, { emoji }),
  remove: (id: number) => call<Message>('DELETE', `/api/messages/${id}`),
  opened: (id: number) => call<{ ok: true; presence?: { online: boolean; lastSeen: number | null } | null }>('POST', `/api/conversations/${id}/open`),
  presence: (active: boolean) => call<{ ok: true }>('POST', '/api/presence', { active }),
  saveWaContact: (jid: string, firstName: string, lastName: string) => call<{ ok: true }>('POST', `/api/whatsapp/contacts/${encodeURIComponent(jid)}`, { firstName, lastName }),
  waProfile: () => call<WaProfile>('GET', '/api/whatsapp/profile'),
  updateWaProfile: (p: { name?: string; about?: string; picture?: string | null }) => call<WaProfile>('POST', '/api/whatsapp/profile', p),
  waStickers: () => call<{ stickers: { id: string; url: string }[] }>('GET', '/api/whatsapp/stickers'),
  removeWaSticker: (id: string) => call<{ stickers: { id: string; url: string }[] }>('DELETE', `/api/whatsapp/stickers/${encodeURIComponent(id)}`),
  importWaStickers: () => call<{ found: number; added: number }>('POST', '/api/whatsapp/stickers/import'),
  sendWaSticker: (id: number, s: { id?: string; image?: string; quoteId?: number }) => call<Message>('POST', `/api/conversations/${id}/wa-sticker`, s),
  block: (id: number, blocked: boolean) => call<Conversation>('POST', `/api/conversations/${id}/block`, { blocked }),
  markUnread: (id: number) => call<Conversation>('POST', `/api/conversations/${id}/unread`),
  markRead: (id: number) => call<{ ok: true }>('POST', `/api/conversations/${id}/read`),
  messageEdits: (id: number) =>
    call<{ current: Message; earlier: { body: string; styles?: Message['styles']; mentions?: Message['mentions']; replacedAt: number; original: boolean }[] }>('GET', `/api/messages/${id}/edits`),
  deletedMessage: (id: number) =>
    call<{
      body: string;
      styles?: Message['styles'];
      mentions?: Message['mentions'];
      attachments: Attachment[];
      preview: LinkPreview | null;
      poll: string | null;
      sticker: Message['sticker'];
      reason: 'deleted' | 'expired';
      deletedAt: number;
    }>('GET', `/api/messages/${id}/deleted`),
  markAllRead: () => call<{ ok: true; chats: number }>('POST', '/api/conversations/read-all'),
  typing: (id: number, typing: boolean) => call<{ ok: true }>('POST', `/api/conversations/${id}/typing`, { typing }),
};

export interface Profile {
  known: boolean;
  givenName: string;
  familyName: string;
  about: string;
  avatar: string | null;
}

export interface ServerSettings {
  sendReadReceipts: boolean;
  sendTypingIndicators: boolean;
  sendLinkPreviews: boolean;
  waHistoryChats: number; // 0 = as many as possible
  waHistoryMessages: number;
  waNativeForward: boolean;
  waHistoryMedia: boolean;
  waShowOnline: boolean;
  quickReactionsMostUsed: boolean;
  account: string | null;
  status: string;
  apiVersion: string | null;
  deviceName: string;
  giphyConfigured: boolean;
  videoConversion?: string; // what converts video: the video chip or the processor
  sessions: number;
}

/**
 * The small version for the chat (server/src/thumbs.ts): a photo at most 720 px wide, or a video's still.
 * GIF images, stickers and other files: the file itself.
 */
export function thumbUrl(a: Attachment) {
  const video = a.contentType.startsWith('video/');
  const photo = a.contentType.startsWith('image/') && !/gif|svg|webp/.test(a.contentType) && !a.sticker;
  return video || photo ? `/api/attachments/${encodeURIComponent(a.id)}/thumb?kind=${video ? 'video' : 'image'}` : attachmentUrl(a.id);
}

/** A blurred preview behind a photo or video while it loads (style for its box). */
export function tinyBehind(a: Attachment) {
  return a.tiny ? { backgroundImage: `url("${a.tiny}")`, backgroundSize: 'cover', backgroundPosition: 'center' } : {};
}

export function attachmentUrl(id: string, download?: string) {
  return `/api/attachments/${encodeURIComponent(id)}${download ? `?download=1&name=${encodeURIComponent(download)}` : ''}`;
}

/** Upload the backup file, streamed (it can be large); progress 0–1. */
export function uploadBackup(file: File, onProgress: (p: number) => void): Promise<{ file: BackupFile | null }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/whatsapp/backup/upload');
    xhr.setRequestHeader('content-type', 'application/octet-stream');
    xhr.setRequestHeader('x-messenger-upload', '1');
    xhr.setRequestHeader('x-file-name', file.name.replace(/[^\x20-\x7e]/g, '_'));
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      let data: { error?: string; file?: BackupFile | null } = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* not json */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve({ file: data.file ?? null });
      else reject(new ApiError(data.error ?? `Upload failed (${xhr.status})`, xhr.status));
    };
    xhr.onerror = () => reject(new ApiError('Upload failed (connection lost). For very large files, copy the file into the backup folder instead.', 0));
    xhr.send(file);
  });
}

export interface UploadLimits {
  sendLimitMb: number; // the most Signal takes
  waSendLimitMb: number; // the most WhatsApp takes (through WAHA)
  maxFileMb: number; // the most you can pick
  oneGoMb: number; // bigger than this is uploaded in pieces
  canShrinkVideo: boolean;
}

/** One piece, with progress; resolves with the server's answer and status. */
function sendPiece(id: string, offset: number, piece: Blob, onProgress: (loaded: number) => void, signal?: AbortSignal) {
  return new Promise<{ status: number; data: { received?: number; error?: string } }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/uploads/${id}`);
    xhr.setRequestHeader('content-type', 'application/octet-stream');
    xhr.setRequestHeader('x-messenger-upload', '1');
    xhr.setRequestHeader('x-offset', String(offset));
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      let data = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* a proxy's own error page */
      }
      resolve({ status: xhr.status, data });
    };
    xhr.onerror = () => resolve({ status: 0, data: {} });
    xhr.onabort = () => reject(new DOMException('Cancelled', 'AbortError'));
    signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(piece);
  });
}

/**
 * Upload a big file in pieces (server/src/uploads.ts), so a reverse proxy's upload limit doesn't matter
 * and nothing big is held in memory. Picks up where it was after a hiccup; pieces get smaller when a
 * proxy refuses them as too large. Returns the upload id to send the message with.
 */
export async function uploadInPieces(file: File, onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<string> {
  const start = await call<{ id: string; chunkMb: number }>('POST', '/api/uploads', { name: file.name, type: file.type, size: file.size });
  let pieceSize = start.chunkMb * 1024 * 1024;
  let offset = 0;
  let failures = 0;
  try {
    while (offset < file.size) {
      if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
      const piece = file.slice(offset, offset + pieceSize);
      const { status, data } = await sendPiece(start.id, offset, piece, (loaded) => onProgress((offset + loaded) / file.size), signal);
      if (status >= 200 && status < 300 && typeof data.received === 'number') {
        offset = data.received;
        failures = 0;
      } else if (status === 409 && typeof data.received === 'number') {
        offset = data.received; // out of step: go on from what arrived
      } else if (status === 413 && pieceSize > 256 * 1024) {
        pieceSize = Math.max(256 * 1024, Math.floor(pieceSize / 4)); // a proxy with a small upload limit
      } else if (status === 401) {
        onUnauthorized.dispatchEvent(new Event('unauthorized'));
        throw new ApiError('Not logged in', 401);
      } else if (status === 404 || ++failures > 6) {
        throw new ApiError(data.error ?? (status ? `Upload failed (${status})` : 'Upload failed (connection lost)'), status);
      } else {
        await new Promise((r) => setTimeout(r, 1000 * failures)); // a hiccup: wait a little, then go on
      }
      onProgress(offset / file.size);
    }
  } catch (e) {
    void call('DELETE', `/api/uploads/${start.id}`).catch(() => {});
    throw e;
  }
  return start.id;
}

export interface WaProfile {
  name: string;
  about: string;
  picture: string | null;
  number: string | null;
}
