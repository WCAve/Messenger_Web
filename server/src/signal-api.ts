/**
 * Thin client for bbernhard/signal-cli-rest-api.
 * Only the endpoints Signal Web needs; see https://bbernhard.github.io/signal-cli-rest-api/
 */
import { config } from './config.js';

export class SignalApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

async function call<T>(method: string, path: string, body?: unknown, timeoutMs = 60_000): Promise<T> {
  const res = await fetch(config.signalApiUrl + path, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  if (!res.ok) {
    let msg = text;
    try {
      msg = JSON.parse(text).error ?? msg;
    } catch {
      /* not json */
    }
    throw new SignalApiError(`${method} ${path} failed (${res.status}): ${msg}`, res.status);
  }
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as T;
  }
}

const enc = encodeURIComponent;

/**
 * File names in "data:<type>;filename=<name>;base64,…". From 0.102 the API refuses the whole send
 * ("Invalid attachment metadata") when a name with a space, bracket or accent isn't in quotes; up to 0.101
 * the quotes would become part of the name. So: quotes from the first time it complains.
 */
let quoteNames = false;
function quoted(dataUri: string): string {
  const end = dataUri.indexOf(';base64,');
  const at = dataUri.indexOf(';filename=');
  if (at < 0 || end < at) return dataUri;
  const name = dataUri.slice(at + 10, end);
  if (/^[\w.+-]+$/.test(name)) return dataUri;
  return `${dataUri.slice(0, at)};filename="${name.replace(/["\\]/g, '\\$&')}"${dataUri.slice(end)}`;
}
async function sendV2(body: { base64_attachments?: string[] }): Promise<SendResponse> {
  const post = () =>
    call<SendResponse>('POST', '/v2/send', { ...body, ...(quoteNames && body.base64_attachments ? { base64_attachments: body.base64_attachments.map(quoted) } : {}), notify_self: false }, 180_000);
  try {
    return await post();
  } catch (e) {
    // Refused while reading the request: nothing was sent yet, so trying again can't send it twice
    if (quoteNames || !body.base64_attachments || !/Invalid attachment metadata/i.test((e as Error).message)) throw e;
    quoteNames = true;
    return post();
  }
}

export interface About {
  versions: string[];
  build: number;
  mode: string;
  version: string;
  capabilities?: Record<string, string[]>;
}

export interface ApiContact {
  number: string;
  uuid: string;
  name: string;
  profile_name: string;
  username: string;
  blocked: boolean;
  given_name: string;
  profile?: { given_name?: string; lastname?: string; about?: string; has_avatar?: boolean };
  nickname?: { name?: string; given_name?: string; family_name?: string };
}

export interface ApiGroup {
  name: string;
  description: string;
  id: string; // "group.<base64>" — used as recipient
  internal_id: string; // signal-cli internal id, as seen in envelopes
  members: string[];
  blocked: boolean;
  member?: boolean;
  admins?: string[];
  pending_invites?: string[];
  pending_requests?: string[];
  invite_link?: string;
  permissions?: Partial<SignalGroupPermissions>;
}

export type SignalPermission = 'only-admins' | 'every-member';
export interface SignalGroupPermissions {
  add_members: SignalPermission;
  edit_group: SignalPermission;
  send_messages: SignalPermission;
}
export type SignalLinkState = 'disabled' | 'enabled' | 'enabled-with-approval';

export const signalApi = {
  about: () => call<About>('GET', '/v1/about', undefined, 10_000),
  /**
   * The linked accounts. Up to 0.101 a list of numbers; from 0.102 a list of { number, aci } (number empty
   * for an account without one: then the aci is what the other endpoints take). Always numbers here.
   */
  accounts: async () => {
    const list = await call<(string | { number?: string; aci?: string | null })[]>('GET', '/v1/accounts', undefined, 10_000);
    return (list ?? []).map((a) => (typeof a === 'string' ? a : a?.number || a?.aci || '')).filter(Boolean);
  },

  /** allRecipients also returns people who aren't in your address book (e.g. group members), with their profile names. */
  contacts: (number: string, allRecipients = false) =>
    call<ApiContact[]>('GET', `/v1/contacts/${enc(number)}${allRecipients ? '?all_recipients=true' : ''}`),
  groups: (number: string) => call<ApiGroup[]>('GET', `/v1/groups/${enc(number)}`),

  send: (body: {
    number: string;
    recipients: string[];
    message: string;
    base64_attachments?: string[];
    quote_timestamp?: number;
    quote_author?: string;
    quote_message?: string;
    edit_timestamp?: number;
    text_mode?: 'normal' | 'styled';
    sticker?: string; // "<pack_id>:<sticker_id>"
    /** Positions in the message *after* the API strips the text_mode=styled markup. */
    mentions?: { start: number; length: number; author: string }[];
    /** The url must start with https:// and appear in the message; title is required. */
    link_preview?: { url: string; title: string; description?: string; base64_thumbnail?: string };
  }) =>
    // notify_self: false, always. Left out, the API turns it ON ("backwards compatibility"), also for
    // groups: your own phone then gets each group message as an incoming one from yourself (on the left)
    // instead of the "sent from another device" copy.
    sendV2(body),

  react: (number: string, body: { recipient: string; reaction: string; target_author: string; timestamp: number }) =>
    call<void>('POST', `/v1/reactions/${enc(number)}`, body),
  unreact: (number: string, body: { recipient: string; reaction: string; target_author: string; timestamp: number }) =>
    call<void>('DELETE', `/v1/reactions/${enc(number)}`, body),

  /** Pinning only works in groups (the API has no way to pin in a one-to-one chat). duration in seconds; left out: no end. */
  pin: (number: string, groupId: string, body: { target_author: string; timestamp: number; duration?: number }) =>
    call<void>('POST', `/v1/groups/${enc(number)}/${enc(groupId)}/pin-message`, body, 60_000),
  unpin: (number: string, groupId: string, body: { target_author: string; timestamp: number }) =>
    call<void>('DELETE', `/v1/groups/${enc(number)}/${enc(groupId)}/pin-message`, body, 60_000),

  /** Every sticker pack signal-cli knows; url is a signal.art link that includes the pack key. */
  stickerPacks: (number: string) =>
    call<{ pack_id: string; url: string; installed: boolean; title: string; author: string }[]>('GET', `/v1/sticker-packs/${enc(number)}`),
  addStickerPack: (number: string, packId: string, packKey: string) =>
    call<void>('POST', `/v1/sticker-packs/${enc(number)}`, { pack_id: packId, pack_key: packKey }, 120_000),

  /** Note: the API removes your profile picture when base64_avatar is left out. */
  updateProfile: (number: string, body: { name: string; about?: string; base64_avatar?: string }) =>
    call<void>('PUT', `/v1/profiles/${enc(number)}`, body, 120_000),
  updateGroup: (number: string, groupId: string, body: { base64_avatar?: string; name?: string; description?: string; expiration_time?: number; group_link?: SignalLinkState; permissions?: Partial<SignalGroupPermissions> }) =>
    call<void>('PUT', `/v1/groups/${enc(number)}/${enc(groupId)}`, body, 120_000),
  group: (number: string, groupId: string) => call<ApiGroup>('GET', `/v1/groups/${enc(number)}/${enc(groupId)}`, undefined, 30_000),
  createGroup: (number: string, body: { name: string; members: string[]; description?: string; group_link?: SignalLinkState; permissions?: SignalGroupPermissions }) =>
    call<{ id: string }>('POST', `/v1/groups/${enc(number)}`, body, 120_000),
  /** Adding someone who asked to join through the link approves them; removing them turns them down. */
  groupMembers: (number: string, groupId: string, add: boolean, members: string[]) =>
    call<void>(add ? 'POST' : 'DELETE', `/v1/groups/${enc(number)}/${enc(groupId)}/members`, { members }, 120_000),
  groupAdmins: (number: string, groupId: string, add: boolean, admins: string[]) =>
    call<void>(add ? 'POST' : 'DELETE', `/v1/groups/${enc(number)}/${enc(groupId)}/admins`, { admins }, 120_000),
  quitGroup: (number: string, groupId: string) => call<void>('POST', `/v1/groups/${enc(number)}/${enc(groupId)}/quit`, undefined, 120_000),

  /** Note: in json-rpc mode a timer of 0 is dropped by the API, so this can't switch the timer off. */
  updateContact: (number: string, body: { recipient: string; expiration_in_seconds?: number }) =>
    call<void>('PUT', `/v1/contacts/${enc(number)}`, body, 60_000),

  createPoll: (number: string, body: { recipient: string; question: string; answers: string[]; allow_multiple_selections: boolean }) =>
    call<{ timestamp?: string }>('POST', `/v1/polls/${enc(number)}`, body, 120_000),
  /** selected_answers count from 1. The API always sends vote-count 1, so a changed vote may not reach everyone. */
  votePoll: (number: string, body: { recipient: string; poll_author: string; poll_timestamp: string; selected_answers: number[] }) =>
    call<void>('POST', `/v1/polls/${enc(number)}/vote`, body, 120_000),
  closePoll: (number: string, body: { recipient: string; poll_timestamp: string }) =>
    call<void>('DELETE', `/v1/polls/${enc(number)}`, body, 120_000),

  deleteAttachment: (id: string) => call<void>('DELETE', `/v1/attachments/${enc(id)}`, undefined, 10_000),

  receipt: (number: string, body: { recipient: string; receipt_type: 'read' | 'viewed'; timestamp: number }) =>
    call<void>('POST', `/v1/receipts/${enc(number)}`, body),

  typing: (number: string, recipient: string, started: boolean) =>
    call<void>(started ? 'PUT' : 'DELETE', `/v1/typing-indicator/${enc(number)}`, { recipient }),

  remoteDelete: (number: string, recipient: string, timestamp: number) =>
    call<unknown>('DELETE', `/v1/remote-delete/${enc(number)}`, { recipient, timestamp }),

  /** Returns a PNG with the device-link QR code. */
  async linkQr(deviceName: string): Promise<Buffer> {
    const res = await fetch(`${config.signalApiUrl}/v1/qrcodelink?device_name=${enc(deviceName)}`, {
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new SignalApiError(`QR code request failed (${res.status}): ${await res.text()}`, res.status);
    return Buffer.from(await res.arrayBuffer());
  },

  /** Streams an attachment that signal-cli downloaded. */
  async attachment(id: string): Promise<Response> {
    const res = await fetch(`${config.signalApiUrl}/v1/attachments/${enc(id)}`, {
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) throw new SignalApiError(`Attachment ${id} not available (${res.status})`, res.status);
    return res;
  },

  /** Profile picture of a person, or a group's avatar. Resolves null when there is none. */
  async avatar(number: string, kind: 'profile' | 'group', id: string): Promise<{ data: Buffer; type: string } | null> {
    const path = kind === 'group' ? `/v1/groups/${enc(number)}/${enc(id)}/avatar` : `/v1/contacts/${enc(number)}/${enc(id)}/avatar`;
    const res = await fetch(config.signalApiUrl + path, { signal: AbortSignal.timeout(30_000) });
    if (res.status === 404) return null;
    if (!res.ok) throw new SignalApiError(`avatar ${res.status}`, res.status);
    const data = Buffer.from(await res.arrayBuffer());
    if (!data.length) return null;
    return { data, type: res.headers.get('content-type') ?? 'application/octet-stream' };
  },

  receiveUrl(number: string): string {
    return config.signalApiUrl.replace(/^http/, 'ws') + `/v1/receive/${enc(number)}`;
  },
};

/** Older signal-cli-rest-api versions answer {timestamp}, newer ones (Oct 2026+) a list of them. */
type SendResponse = { timestamp?: string | number } | { timestamp?: string | number }[];

/** The Signal timestamp of a message we just sent, whichever response shape the API used. */
export function sentTimestamp(res: SendResponse | undefined): number | null {
  const raw = Array.isArray(res) ? res[0]?.timestamp : res?.timestamp;
  const ts = Number(raw);
  return Number.isSafeInteger(ts) && ts > 0 ? ts : null;
}

/** signal-cli-rest-api addresses groups as "group." + base64(internal_id). */
export function groupRecipientId(internalId: string): string {
  return 'group.' + Buffer.from(internalId, 'utf8').toString('base64');
}
