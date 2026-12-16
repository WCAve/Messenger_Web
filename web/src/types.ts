/**
 * The JSON shapes the server sends (conversationDto, messageDto … in server/src/store.ts) and the live
 * events (ServerEvent, mirrored from server/src/events.ts). Keep both sides in step when changing one.
 */
export type SignalStatus = 'starting' | 'unreachable' | 'wrong_mode' | 'unlinked' | 'connecting' | 'connected' | 'disabled';

export type Network = 'signal' | 'whatsapp';

export interface BackupState {
  stage: 'idle' | 'decrypting' | 'importing' | 'media' | 'done' | 'failed';
  file?: BackupFile | null;
  progress?: { done: number; total: number; phase?: 'scan' | 'copy' };
  result?: { chats: number; messages: number; reactions: number; files: number; skipped: number; mediaFound?: number; mediaMissing?: number; labels?: number; labelGroups?: number; labelsOnly?: boolean };
  error?: string;
}
export interface BackupFile {
  name: string;
  size: number;
  at: number;
  app?: string;
}

export interface WaState {
  status: 'disabled' | 'unreachable' | 'starting' | 'scan_qr' | 'connected' | 'failed' | 'stopped';
  me?: string;
  name?: string;
  engine?: string;
  /** What this WAHA engine can do (GOWS: no pinning messages, archiving on the phone, "about" or blocking) */
  features?: { pinMessages: boolean; archive: boolean; about: boolean; block: boolean };
  version?: string;
  error?: string;
  importing?: boolean;
  importProgress?: { done: number; total: number; waiting?: boolean };
  lastImport?: { chats: number; messages: number; at: number; error?: string; skipped?: number };
  catchUp?: { running: boolean; at?: number; chats?: number; messages?: number; error?: string };
  backup?: BackupState;
}

export interface SignalState {
  status: SignalStatus;
  account?: string;
  apiVersion?: string;
  error?: string;
}

export interface Conversation {
  id: number;
  network: Network;
  kind: 'direct' | 'group';
  title: string;
  number: string | null;
  username: string | null;
  avatar: string | null;
  members?: { key: string; name: string; label?: string | null; avatar?: string | null }[];
  lastMessageAt: number | null;
  lastMessage: { text: string; outgoing: boolean; status: string | null; authorName: string | null } | null;
  unread: number;
  markedUnread: boolean; // "Mark as unread"
  blocked: boolean;
  archived: boolean;
  expireTimer: number; // disappearing messages, seconds; 0 = off
  pinnedAt: number | null;
  mutedUntil: number; // ms; 0 = not muted
  // groups only
  left?: boolean; // you're no longer in it
  admin?: boolean; // you're an admin
  sendAdminsOnly?: boolean; // only admins may send messages
}

export type Who = 'all' | 'admins';
export interface GroupSettings {
  editInfo: Who;
  sendMessages: Who;
  addMembers: Who;
  approveMembers: boolean;
}
export interface GroupPerson {
  key: string;
  name: string;
  number: string | null;
  avatar: string | null;
}
export interface GroupDetails {
  network: Network;
  member: boolean;
  admin: boolean;
  canEditInfo: boolean;
  canAddMembers: boolean;
  settings: GroupSettings | null;
  inviteLink: string | null;
  linkEnabled: boolean;
  canResetLink: boolean;
  requests: GroupPerson[];
  invited: GroupPerson[];
  labels: Record<string, string>;
  myLabel: string | null;
  labelsSupported: boolean;
}
export type GroupAction =
  | { action: 'rename'; name: string }
  | { action: 'describe'; description: string }
  | { action: 'settings'; settings: Partial<GroupSettings> }
  | { action: 'add' | 'remove' | 'promote' | 'demote' | 'approve' | 'reject'; members: string[] }
  | { action: 'link'; op: 'reset' | 'enable' | 'disable' }
  | { action: 'leave' }
  | { action: 'label'; label: string | null };

export interface Attachment {
  id: string;
  contentType: string;
  filename?: string | null;
  size?: number | null;
  width?: number | null;
  height?: number | null;
  voiceNote?: boolean;
  caption?: string | null;
  tiny?: string; // photos and videos: a blurred 24 px preview (data: URL), shown while the thumbnail loads
  gif?: boolean;
  sticker?: boolean; // WhatsApp sticker
  pending?: boolean; // WhatsApp history: not on the server yet, fetched when opened (can take a while)
  missing?: boolean; // WhatsApp couldn't provide it any more
  motion?: boolean; // WhatsApp motion photo: the short video that goes with the photo
}

export interface Member {
  key: string;
  name: string;
  number: string | null;
  username: string | null;
  about: string | null;
  admin: boolean;
  avatar: string | null;
  label?: string | null; // member label (WhatsApp)
}

export interface MediaItem {
  messageId: number;
  sentAt: number;
  authorName: string;
  attachment: Attachment;
}

export interface ConversationInfo extends Conversation {
  description: string | null;
  about: string | null;
  members?: Member[];
  memberCount: number;
  media: MediaItem[];
  files: MediaItem[];
  links: { messageId: number; sentAt: number; authorName: string; url: string }[];
  /** One-to-one chats: the groups you share with them */
  commonGroups?: { id: number; title: string; avatar: string | null; memberCount: number }[];
}

export interface StickerItem {
  id: number;
  emoji: string | null;
  url: string;
}

export interface StickerPack {
  packId: string;
  title: string;
  author: string;
  installed: boolean;
  hidden?: boolean; // hidden here (sticker manager); still installed in Signal
  cover: StickerItem;
  stickers: StickerItem[];
}

/** Packs made in Messenger Web's sticker manager, and WhatsApp stickers not in one yet. */
export interface LocalStickers {
  packs: { id: string; title: string; stickers: { id: string; url: string; key?: string | null }[]; cover: { id: string; url: string } | null }[];
  unsorted: { id: string; url: string; key?: string | null }[];
}

/** Favourites and most used stickers (the picker's ⭐ tab). key: "sig:<pack>:<id>" or "loc:<hash>". */
export interface TopSticker {
  key: string;
  url: string;
  pick: { packId: string; stickerId: number } | { localId: string };
  uses: number;
  favorite: boolean;
}
/** The picker's sticker search: text read in stickers, your packs' names. */
export interface StickerReading {
  available: boolean; // text reading (OCR) on this server
  done: number;
  total: number;
  pictures: { model: string; done: number } | null; // picture search, when a model is downloaded
  looks?: { done: number; groups: number; stickers: number }; // fingerprints for look-alikes (sorting later)
}
export type StickerPick = { localId: string } | { packId: string; stickerId: number };
export interface StickerTag {
  tag: string;
  learned: boolean; // from a search you sent it after
}
export interface StickerSearch {
  results: { key: string; url: string; pick: StickerPick; text?: string; tags?: string[] }[];
  pictures: { key: string; url: string; pick: { localId: string }; score: number }[];
  reading: StickerReading;
}
/** Optional models (Settings → Stickers) */
export interface ModelsInfo {
  choices: { id: string; label: string; description: string; size: number }[];
  installed: string | null;
  download: { id: string; done: number; total: number; error?: string; finished?: boolean } | null;
  reading: StickerReading;
}
export interface TopStickers {
  favorites: TopSticker[];
  used: TopSticker[];
}

export interface Recipient {
  key: string;
  name: string;
  avatar: string | null;
  deliveredAt: number | null;
  readAt: number | null;
}

export interface Message {
  id: number;
  rev: number; // snapshot revision; higher wins
  sticker: { packId: string; stickerId: number; emoji: string | null; url: string } | null;

  conversationId: number;
  sentAt: number;
  author: string;
  authorName: string;
  outgoing: boolean;
  kind: 'message' | 'sticker' | 'system' | 'poll';
  body: string | null;
  attachments: Attachment[];
  quote: {
    sentAt: number;
    author: string;
    authorName: string;
    text: string;
    /** What the quoted message holds when it's not just text (a thumbnail for stickers and photos). */
    media?: { kind: 'sticker' | 'gif' | 'image' | 'video' | 'audio' | 'file'; label: string; thumb: string | null };
    unlinked?: boolean;
    /** A private reply: the quoted message is in this group. */
    chat?: { id: number; title: string };
  } | null;
  reactions: { emoji: string; author: string; authorName: string }[];
  status: 'pending' | 'sent' | 'delivered' | 'read' | 'failed' | null;
  error: string | null;
  read: boolean;
  edited: boolean;
  editVersions: number; // earlier versions kept (edit history); 0 for edits from before it existed
  deleted: boolean;
  /** Deleted, but what it said was kept: someone else deleted it, or a disappearing message ran out. */
  kept?: 'deleted' | 'expired';
  forwarded?: number; // WhatsApp: 1 = forwarded, 2 = forwarded many times
  /** Ranges in UTF-16 offsets over body (which already has "@Name" for each mention). */
  styles?: StyleRange[];
  mentions?: { start: number; length: number; key: string; name: string }[];
  preview: LinkPreview | null;
  poll: Poll | null;
  /** Contact cards someone shared */
  contacts?: SharedContact[] | null;
  expiresIn?: number; // seconds
  expiresAt?: number; // ms; unset until the countdown starts (received messages: once read)
}

export interface Poll {
  question: string;
  multiple: boolean;
  closed: boolean;
  options: { text: string; voters: { key: string; name: string }[] }[];
  mine: number[]; // indexes you voted for
  totalVoters: number;
}

export type TextStyle = 'BOLD' | 'ITALIC' | 'STRIKETHROUGH' | 'MONOSPACE' | 'SPOILER';
export interface StyleRange {
  start: number;
  length: number;
  style: TextStyle;
}

export interface LinkPreview {
  url: string;
  title?: string | null;
  description?: string | null;
  image?: Attachment | null;
}

export interface SearchResult {
  id: number;
  conversationId: number;
  conversationTitle: string;
  group: boolean;
  sentAt: number;
  authorName: string;
  outgoing: boolean;
  snippet: string;
}

export interface SharedContact {
  name: string;
  numbers: string[];
  organization?: string;
}

export interface WaContact {
  jid: string;
  name: string;
  number: string | null;
}

export interface DirectoryContact {
  key: string;
  uuid: string | null;
  number: string | null;
  name: string;
  username: string | null;
}

export type ServerEvent =
  | { type: 'state'; state: SignalState }
  | { type: 'wastate'; state: WaState }
  | { type: 'conversation'; conversation: Conversation }
  | { type: 'message'; message: Message }
  | { type: 'typing'; conversationId: number; author: string; authorName: string; started: boolean; recording?: boolean }
  | { type: 'presence'; conversationId: number; online: boolean; lastSeen: number | null }
  | { type: 'receipt'; messageId: number }
  | { type: 'remove'; conversationId: number; messageId: number }
  | { type: 'group'; conversationId: number }
  | { type: 'pins'; conversationId: number; pins: Pin[] }
  | { type: 'ping'; every?: number };

/** A pinned message (the bar under the chat's header) */
export interface Pin {
  messageId: number;
  sentAt: number;
  author: string;
  authorName: string;
  text: string;
  pinnedBy: string;
  pinnedAt: number;
  expiresAt: number | null;
}

/** The sticker sorting game (StickerSorter.tsx) */
export interface SortCard {
  id: string;
  key: string;
  url: string;
  tags: string[];
  size: number;
  animated: boolean;
}
