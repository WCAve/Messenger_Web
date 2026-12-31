/**
 * Signing in: one password (APP_PASSWORD), sessions as random tokens in an HttpOnly cookie. The
 * database stores only a SHA-256 of each token. Failed attempts are limited per client address (see
 * Router: behind a proxy that's the last X-Forwarded-For entry).
 */
import crypto from 'node:crypto';
import { config } from './config.js';
import { db, kvGet, kvSet } from './db.js';

export const SESSION_COOKIE = 'sw_session';

function hash(s: string) {
  return crypto.createHash('sha256').update(s).digest();
}

export function passwordMatches(candidate: string) {
  return crypto.timingSafeEqual(hash(candidate), hash(config.password));
}

export function createSession(): { token: string; expires: Date } {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  const expires = now + config.sessionDays * 86400_000;
  db.prepare('INSERT INTO sessions (token, created_at, expires_at) VALUES (?, ?, ?)').run(hash(token).toString('hex'), now, expires);
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
  return { token, expires: new Date(expires) };
}

export function destroySession(token: string | undefined) {
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(hash(token).toString('hex'));
}

export function destroyAllSessions() {
  db.prepare('DELETE FROM sessions').run();
}

/**
 * At startup: a different APP_PASSWORD than last time signs every browser out. Remembered as a salted scrypt
 * hash. The first time there's nothing to compare with, so nobody is signed out.
 */
export function signOutIfPasswordChanged(): boolean {
  const [salt, was] = (kvGet('password_check') ?? '').split(':');
  if (was && crypto.scryptSync(config.password, salt, 32).toString('hex') === was) return false;
  const fresh = crypto.randomBytes(16).toString('hex');
  kvSet('password_check', `${fresh}:${crypto.scryptSync(config.password, fresh, 32).toString('hex')}`);
  if (!was) return false;
  destroyAllSessions();
  return true;
}

export function activeSessionCount(): number {
  return db.prepare<[number], { n: number }>('SELECT count(*) AS n FROM sessions WHERE expires_at > ?').get(Date.now())!.n;
}

export function isValidSession(token: string | undefined): boolean {
  if (!token) return false;
  const row = db.prepare<[string], { expires_at: number }>('SELECT expires_at FROM sessions WHERE token = ?').get(hash(token).toString('hex'));
  return !!row && row.expires_at > Date.now();
}

// --- brute-force protection: 10 failed attempts per IP per 15 minutes ---
// Behind a proxy that IP is what the connecting machine says it is. So that machine itself (`peer:…`) also has
// a limit, a higher one because it can be a proxy with several people behind it.
const failures = new Map<string, { count: number; until: number }>();

export function loginBlocked(ip: string, max = 10): number {
  const f = failures.get(ip);
  if (!f) return 0;
  if (f.until < Date.now()) {
    failures.delete(ip);
    return 0;
  }
  return f.count >= max ? Math.ceil((f.until - Date.now()) / 1000) : 0;
}

export function recordLoginFailure(ip: string) {
  // Forget expired entries, so a flood of addresses can't grow this map forever.
  if (failures.size > 1000) for (const [k, v] of failures) if (v.until < Date.now()) failures.delete(k);
  const f = failures.get(ip);
  if (!f || f.until < Date.now()) failures.set(ip, { count: 1, until: Date.now() + 15 * 60_000 });
  else f.count++;
}

export function clearLoginFailures(ip: string) {
  failures.delete(ip);
}
