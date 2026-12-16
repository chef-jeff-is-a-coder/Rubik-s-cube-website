// src/session.mjs: PIN hashing and the session cookie for username + PIN accounts.
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const KEY_LENGTH = 32;
export const SESSION_COOKIE = '__Host-cube_session';
export const SESSION_DAYS = 180;

export async function hashPin(pin, salt = randomBytes(16)) {
  return { hash: await scryptAsync(pin, salt, KEY_LENGTH), salt };
}

export async function pinMatches(pin, hash, salt) {
  const { hash: candidate } = await hashPin(pin, salt);
  return candidate.length === hash.length && timingSafeEqual(candidate, hash);
}

export const newToken = () => randomBytes(32).toString('base64url');
export const tokenHash = (token) => createHash('sha256').update(token).digest();

// The session token from the request's cookie, or null.
export function tokenOf(request) {
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const pair = part.trim();
    const at = pair.indexOf('=');
    if (at > 0 && pair.slice(0, at) === SESSION_COOKIE) return pair.slice(at + 1) || null;
  }
  return null;
}

export const sessionCookie = (token) =>
  `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${SESSION_DAYS * 86400}; HttpOnly; Secure; SameSite=Lax`;
export const clearedCookie = () => `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
