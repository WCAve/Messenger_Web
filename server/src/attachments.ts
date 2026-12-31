/**
 * Attachments are copied out of the signal-cli container into our own data dir,
 * so Signal Web keeps them even if the Signal API container is recreated.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { config } from './config.js';
import { signalApi } from './signal-api.js';

const SAFE_ID = /^[A-Za-z0-9._-]{1,200}$/;

export function isSafeId(id: string) {
  return SAFE_ID.test(id) && !id.startsWith('.');
}

export function localPath(id: string) {
  if (!isSafeId(id)) throw new Error('invalid attachment id');
  return path.join(config.attachmentsDir, id);
}

/**
 * True when a downloaded MP4/MOV has a video track but no sound track (how Signal sends GIFs).
 * Null when the file isn't available locally. Only looks at files up to 25 MB.
 */
export function isSilentVideo(id: string): boolean | null {
  if (!isSafeId(id)) return null;
  const file = localPath(id);
  if (!fs.existsSync(file)) return null;
  const size = fs.statSync(file).size;
  if (size > 25 * 1024 * 1024) return false;
  const buf = fs.readFileSync(file);
  let video = false;
  let sound = false;
  // Each track's 'hdlr' box: type(4) version/flags(4) pre_defined(4) handler_type(4)
  for (let i = buf.indexOf('hdlr'); i >= 0 && i + 16 <= buf.length; i = buf.indexOf('hdlr', i + 4)) {
    const handler = buf.toString('latin1', i + 12, i + 16);
    if (handler === 'soun') sound = true;
    if (handler === 'vide') video = true;
  }
  return video && !sound;
}

const KEEP_FREE = Number(process.env.KEEP_FREE_MB ?? 500) * 1024 * 1024; // the database needs room to keep working

async function checkRoom(size = 0) {
  const d = await fs.promises.statfs(config.attachmentsDir);
  if (d.bavail * d.bsize - size < KEEP_FREE) throw new Error('not enough free disk space to download files');
}

/** Save a download. Stops while there's still disk space left, and leaves nothing behind when it fails. */
export async function saveDownload(res: Response, file: string) {
  const tmp = file + '.part';
  let since = 0;
  const watch = new Transform({
    transform(chunk: Buffer, _enc, done) {
      since += chunk.length;
      if (since < 32 * 1024 * 1024) return done(null, chunk);
      since = 0; // the size isn't always said beforehand: look again now and then
      checkRoom().then(() => done(null, chunk), done);
    },
  });
  try {
    await checkRoom(Number(res.headers.get('content-length')) || 0);
    await pipeline(Readable.fromWeb(res.body as never), watch, fs.createWriteStream(tmp));
    fs.renameSync(tmp, file);
  } catch (e) {
    await res.body?.cancel().catch(() => {});
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

const inflight = new Map<string, Promise<boolean>>();

/** Other sources of attachments (WhatsApp files fetched on first view), plugged in to avoid import cycles. */
export const attachmentHooks = {
  whatsapp: (_id: string): Promise<boolean> => Promise.resolve(false),
};

/** Copy an attachment from the Signal API into local storage. Resolves true when it's available locally. */
export function fetchAttachment(id: string): Promise<boolean> {
  if (!isSafeId(id)) return Promise.resolve(false);
  const file = localPath(id);
  if (fs.existsSync(file)) return Promise.resolve(true);
  if (id.startsWith('wa-')) return attachmentHooks.whatsapp(id);
  let p = inflight.get(id);
  if (!p) {
    p = (async () => {
      try {
        await saveDownload(await signalApi.attachment(id), file);
        return true;
      } catch (e) {
        if (/disk space/.test((e as Error).message)) console.warn(`attachment ${id}: ${(e as Error).message}`);
        return false;
      } finally {
        inflight.delete(id);
      }
    })();
    inflight.set(id, p);
  }
  return p;
}

const EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'video/mp4': '.mp4',
  'audio/mpeg': '.mp3',
  'audio/ogg': '.ogg',
  'audio/aac': '.aac',
  'application/pdf': '.pdf',
};

/**
 * The name a file is sent under, always with an ending. signal-cli goes by the ending, not by the type we
 * give it; without one it looks at the first bytes and takes a WebP picture for a WAV sound file (both
 * start with "RIFF"), so a sticker showed up on phones as a voice message that won't play.
 */
export function sendName(a: { filename?: string | null; contentType: string }): string {
  const name = (a.filename || 'file').replace(/[;,\r\n/\\]/g, '_');
  return path.extname(name) ? name : name + (EXT[a.contentType] ?? '');
}

/** Store an outgoing attachment; returns its local id. */
export function saveOutgoing(data: Buffer, contentType: string, filename?: string): string {
  const id = newOutgoingId(contentType, filename);
  fs.writeFileSync(localPath(id), data);
  return id;
}

/** A fresh id for an outgoing attachment (the file is put at localPath(id) by the caller). */
export function newOutgoingId(contentType: string, filename?: string): string {
  const ext = path.extname(filename ?? '').replace(/[^A-Za-z0-9.]/g, '').slice(0, 10) || EXT[contentType] || '';
  return 'out-' + crypto.randomBytes(12).toString('hex') + ext;
}
