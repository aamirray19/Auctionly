import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type NextRequest, type NextResponse } from 'next/server';
import { AuctionError, type Actor } from './auction.ts';
import { localDatabase, localDirectory, localMode, store, supabaseClient } from './store.ts';

const COOKIE = 'auctionly_session';
const SESSION_SECONDS = 60 * 60 * 24 * 30;
let localSecret: string | undefined;

function secret(): string {
  const configured = process.env.AUCTIONLY_SESSION_SECRET;
  if (configured && Buffer.byteLength(configured) >= 32) return configured;
  if (!localMode()) throw new AuctionError('Auctionly’s server configuration is incomplete.', 503);
  if (!localSecret) {
    const path = resolve(localDirectory(), 'session.key');
    try {
      writeFileSync(path, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    localSecret = readFileSync(path, 'utf8');
  }
  return localSecret;
}

function digest(purpose: string, value: string) {
  return createHmac('sha256', secret()).update(purpose).update('\x00').update(value).digest('base64url');
}

function matches(a: string, b: string): boolean {
  const first = Buffer.from(a);
  const second = Buffer.from(b);
  return first.length === second.length && timingSafeEqual(first, second);
}

export function newGuest(): Actor {
  return { id: randomUUID(), role: 'guest' };
}

export function readActor(request: NextRequest): Actor | null {
  const value = request.cookies.get(COOKIE)?.value;
  if (!value) return null;
  const [payload, signature, extra] = value.split('.');
  if (!payload || !signature || extra || !matches(signature, digest('session', payload))) return null;
  try {
    const { id, role, expires } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return expires > Date.now() && (role === 'admin' || role === 'guest') && typeof id === 'string'
      ? { id, role }
      : null;
  } catch {
    return null;
  }
}

export function writeActor(response: NextResponse, actor: Actor | null) {
  const payload = actor
    ? Buffer.from(JSON.stringify({ ...actor, expires: Date.now() + SESSION_SECONDS * 1000 })).toString(
        'base64url',
      )
    : '';
  response.cookies.set(COOKIE, actor ? `${payload}.${digest('session', payload)}` : '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: actor ? SESSION_SECONDS : 0,
  });
  return response;
}

function roomCodeKey() {
  return Buffer.from(digest('room-code-key', 'v1'), 'base64url');
}

export function newRoomCode(): string {
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', roomCodeKey(), iv);
  const encrypted = Buffer.concat([cipher.update(code, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString('base64url')).join('.');
}

export function openRoomCode(sealed: string): string {
  const [iv, tag, ciphertext] = sealed.split('.').map((part) => Buffer.from(part, 'base64url'));
  const decipher = createDecipheriv('aes-256-gcm', roomCodeKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

export function validRoomCode(code: string, sealed: string | null): boolean {
  return !!sealed && matches(code, openRoomCode(sealed));
}

export function captainCodeFor(roomId: string, teamId: string): string {
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  const bytes = Buffer.from(digest('captain-team-code', `${roomId}:${teamId}`), 'base64url');
  return Array.from(bytes.subarray(0, 10), (byte) => alphabet[byte & 31]).join('');
}

export function validCaptainCode(roomId: string, teamId: string, code: string): boolean {
  return matches(code, captainCodeFor(roomId, teamId));
}

function networkIdentity(request: NextRequest): string | null {
  if (process.env.VERCEL) return request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() || null;
  if (process.env.NETLIFY) return request.headers.get('x-nf-client-connection-ip');
  if (localMode()) return 'local-development';
  return null;
}

export async function limit(
  request: NextRequest,
  scope: string,
  identity: string,
  max: number,
  networkMax: number,
  seconds: number,
) {
  const network = networkIdentity(request);
  if (
    network &&
    !(await store().takeRate(digest('limit', `${scope}:network:${network}`), networkMax, seconds))
  ) {
    throw new AuctionError('Too many attempts. Wait a few minutes and try again.', 429);
  }
  if (!(await store().takeRate(digest('limit', `${scope}:identity:${identity}`), max, seconds))) {
    throw new AuctionError('Too many attempts. Wait a few minutes and try again.', 429);
  }
}

export async function sendAdminCode(email: string): Promise<string | null> {
  if (!localMode()) {
    const { error } = await supabaseClient('login').auth.signInWithOtp({ email });
    if (error)
      throw new AuctionError(
        'A sign-in code could not be sent. Try again in a moment.',
        error.status === 429 ? 429 : 502,
      );
    return null;
  }
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const db = localDatabase();
  db.prepare('delete from login_codes where expires <= ?').run(Date.now());
  db.prepare(
    `insert into login_codes (email, digest, expires) values (?, ?, ?) on conflict (email)
    do update set digest = excluded.digest, expires = excluded.expires`,
  ).run(email, digest('login-code', `${email}:${code}`), Date.now() + 10 * 60 * 1000);
  return code;
}

export async function verifyAdminCode(email: string, code: string): Promise<Actor> {
  if (!localMode()) {
    const { data, error } = await supabaseClient('login').auth.verifyOtp({
      email,
      token: code,
      type: 'email',
    });
    if (error || !data.user || !data.session)
      throw new AuctionError('That code is invalid or expired. Check the code or request a new one.', 401);
    return { id: data.user.id, role: 'admin' };
  }
  const accepted = localDatabase()
    .prepare('delete from login_codes where email = ? and digest = ? and expires > ? returning email')
    .get(email, digest('login-code', `${email}:${code}`), Date.now());
  if (!accepted)
    throw new AuctionError('That code is invalid or expired. Check the code or request a new one.', 401);
  const id = Buffer.from(digest('local-admin', email), 'base64url').subarray(0, 16);
  id[6] = (id[6] & 15) | 64;
  id[8] = (id[8] & 63) | 128;
  const hex = id.toString('hex');
  return {
    id: [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-'),
    role: 'admin',
  };
}
